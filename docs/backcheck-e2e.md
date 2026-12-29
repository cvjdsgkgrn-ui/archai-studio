# 回校端到端链路（E2E）

> **现状更新（2026-12-29）**：项目级回校 UI 已在 Stage 10「深化」落地（`packages/web/src/views/stages/deepen/DeepenChecklistPane.tsx`、`DeepenHistoryPane.tsx`），走 `/api/v1/projects/:id/deepen/{checklist,check,check-history}` 并将记录存入 `backcheck_runs`；本文件记录的通用无状态 `POST /api/v1/backcheck` 仍保留为独立 API 契约。`scripts/smoke-backcheck.mjs` 已补齐 `/api/v1` 前缀。

把「人在表单里填判据」到「界面上看到逐行结论」串成一条时间线。字段契约不在本文重写，见 `docs/backcheck-api.md`。

**现状一句话**：中间四步（HTTP 入站 → controller 校验 → `backcheckRows` 计算 → 响应）已实现并有测试；**首尾两步（前端表单、表格渲染）在 `packages/web` 里都还没有实现**，下文标「待做」。

## 链路总览

| #   | 环节               | 文件                                                            | 函数 / 符号                               | 状态   |
| --- | ------------------ | --------------------------------------------------------------- | ----------------------------------------- | ------ |
| 1   | 前端表单           | `packages/web/src/views/BackcheckView.tsx`（未创建）            | `BackcheckView()` / `submit()`            | 待做   |
| 2   | POST /backcheck    | `packages/api/src/configure-app.ts`、`packages/api/src/main.ts` | `configureAppBeforeInit()`、`bootstrap()` | 已实现 |
| 3   | controller 校验    | `packages/api/src/modules/backcheck/backcheck.controller.ts`    | `BackcheckController.run()`               | 已实现 |
| 4   | backcheckRows 计算 | `packages/core/src/geometry/backcheck.ts`                       | `backcheckRows()`                         | 已实现 |
| 5   | 响应               | 同 controller + `backcheck.types.ts`                            | `run()` 的返回组装                        | 已实现 |
| 6   | 表格渲染           | `packages/web/src/views/BackcheckView.tsx`（未创建）            | `ResultTable()`（未创建）                 | 待做   |

---

## 1. 前端表单（待做，当前不存在）

**现状**：`packages/web/src` 全目录搜 `backcheck` / `回校` 零命中；`packages/web/src/App.tsx` 只挂了 `projects` / `settings` / `agent` / `project` 四个视图，`packages/web/src/lib/router.ts` 的 `Route` 里也没有回校路由。

今天能触发这条链路的只有两处，都不是表单：

- `scripts/smoke-backcheck.mjs`：顶层 `await fetch`，没有函数名（且路径有误，见第 2 步）。
- `tests/api/backcheck-controller.test.ts`：`inject(app, 'POST', '/api/v1/backcheck', …)`。

**待做落点**（下列文件与函数名尚不存在，是补齐时的位置，不是现状）：

- 视图：`packages/web/src/views/BackcheckView.tsx` → `BackcheckView()`，内部提交函数 `submit()`。
- 请求：走 `packages/web/src/lib/api.ts` 的唯一出口 `request()` / `api.post()`；`BASE = '/api/v1'`（`api.ts` L9）会自动拼上前缀，所以调用参数写相对路径 `'/backcheck'` 就是 `POST /api/v1/backcheck`。
- 类型：`packages/web/src/lib/types.ts` 目前没有 `BackcheckRequest` / `BackcheckResponse`（零命中），待做时按 `docs/backcheck-api.md` 补。

表单只需产出一个 `criteria` 数组，每项五个字段：

```json
{
  "criteria": [
    { "label": "墙厚", "expected": 200, "actual": 204, "kind": "pct", "unit": "mm" },
    { "label": "层高", "expected": 3000, "actual": 3080, "kind": "abs", "unit": "mm" }
  ]
}
```

## 2. POST /backcheck（HTTP 入站）

契约与代码注释里写的 `POST /backcheck` 是**控制器相对路径**；线上真实路径是 **`POST /api/v1/backcheck`**。

- 前缀：`packages/api/src/configure-app.ts` → `API_PREFIX = 'api/v1'`（L20），`configureAppBeforeInit()`（L23）里 `app.setGlobalPrefix(API_PREFIX)`（L27）。
- 守卫：同一个函数里 `mountLocalhostGuard(...)`（L26）先挂 Host / Origin 判断。
- 启动：`packages/api/src/main.ts` → `bootstrap()`（L7），`app.listen(port, '127.0.0.1')`（L20），默认端口 `4399`（`ARCHAI_PORT` 可覆盖）。
- 注册：`packages/api/src/app.module.ts` L20 import `BackcheckModule`，L42 放进 `imports`；`packages/api/src/modules/backcheck/backcheck.module.ts` 的 `BackcheckModule` 只声明 `controllers: [BackcheckController]`，无 provider、无数据库依赖。
- 媒体类型：`application/json`；成功状态码 **201**（Nest 对 `@Post` 的默认值，控制器没有 `@HttpCode` 覆盖）。

**已知不一致**：`scripts/smoke-backcheck.mjs` L7 把地址写死成 `http://127.0.0.1:4399/backcheck`，漏了 `/api/v1`。实测该路径返回 **404**，详见「实测记录」B 组。这是脚本问题，不是接口问题。

## 3. controller 校验

文件：`packages/api/src/modules/backcheck/backcheck.controller.ts`

- 类：`BackcheckController`（L12），路由 `@Post('backcheck')`（L13），方法 `run(body)`（L15）。
- 校验只有一处，L16–L18：

```ts
if (!body || !Array.isArray(body.criteria) || body.criteria.length === 0) {
  throw badRequest('criteria 不能为空');
}
```

- `badRequest()` 在 `packages/api/src/common/http-error.ts` L12，返回 `HttpError(400)`（类定义 L3）；错误响应由 `configure-app.ts` 里注册的 `LegacyShapeExceptionFilter` 统一成 `{ error, code }`。
- 这一道门只查「`criteria` 是非空数组」。字段级一概不查：`label` / `expected` / `actual` / `kind` / `unit` 缺了、类型错了、`kind` 非法，都放行，交给 core 静默降级（见 `docs/backcheck-api.md` 的 400 四种情况）。

## 4. backcheckRows 计算

文件：`packages/core/src/geometry/backcheck.ts`，入口 `backcheckRows(input)`（L45）。

- 逐条 `input.criteria.map(...)`，顺序原样保留，返回新数组，不改入参。
- 尺子由 `criterion.kind` 决定，L47–L50：

```ts
const ok =
  criterion.kind === 'pct'
    ? withinPct(criterion.actual, criterion.expected, PCT_TOLERANCE)
    : withinAbs(criterion.actual, criterion.expected, ABS_TOLERANCE_MM);
```

- 常量写死在同文件：`PCT_TOLERANCE = 5`（L35，百分数语义，即 5%）、`ABS_TOLERANCE_MM = 50`（L38，毫米）。
- `verdict` 由 `ok` 映射：`ok ? 'ok' : 'fail'`；**没有 warn 档**，类型就是 `'ok' | 'fail'`。
- `delta` 交给 `formatDelta(criterion.actual, criterion.expected, criterion.unit)`（L58）。

下游全部复用 `packages/core/src/geometry/tolerance.ts`，不在 backcheck 里另写一套：

| 函数                                    | 位置 | 口径                                                                                                                         |
| --------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------- |
| `withinPct(actual, expected, pct)`      | L35  | 闭区间；用交叉相乘 `diff * 100 <= \|expected\| * pct` 代替除法；`expected === 0` 时要求 `actual === 0`；非有限数直接 `false` |
| `withinAbs(actual, expected, absTolMm)` | L51  | `Math.abs(actual - expected) <= absTolMm`，闭区间；非有限数 `false`                                                          |
| `formatDelta(actual, expected, unit)`   | L70  | `actual - expected`；`mm` 取整、`m²` 两位、`m` 三位，表外单位默认两位；恰好相等输出 `±0 <unit>`；非有限数输出 `—`            |

导出链：`packages/core/src/index.ts` L19 `export * from './geometry/tolerance.js'`、L20 `export * from './geometry/backcheck.js'`，所以 API 侧 `import { backcheckRows } from '@archai/core'` 拿到的就是这一份。

## 5. 响应

回到 `BackcheckController.run()` 组装，L20–L25：

```ts
const rows = backcheckRows({ criteria: body.criteria });
const failCount = rows.filter((row) => row.verdict === 'fail').length;
const warnCount = 0; // core 暂无 warn 档，占位
return { rows, summary: { pass: failCount === 0, failCount, warnCount } };
```

响应体形状（类型定义在 `packages/api/src/modules/backcheck/backcheck.types.ts`）：

- `rows[]`：`label` / `expected` / `actual` / `delta` / `verdict`，长度与顺序同 `criteria`。
- `summary`：`pass`（等价于 `failCount === 0`）、`failCount`、`warnCount`（当前恒为 0）。

传输层由 Fastify 做 JSON 序列化，状态码 201。三个序列化边界必须知道：

1. `label` 缺失时值为 `undefined`，`JSON.stringify` 会**丢掉整个键**，前端按类型读会拿到 `undefined`。
2. `actual` / `expected` 为 `NaN` / `Infinity` 时，判定为 `fail`、`delta` 为 `—`，但序列化后该字段变成 `null`（JSON 不支持这两个数值）。
3. `warn` 目前不可达，不要按三档写分支。

## 6. 表格渲染（待做）

**现状**：`packages/web/src/components/` 里没有表格组件，只有 `Card` / `Field` / `Button` / `Callout` / `ErrorNote` / `Layout` / `StageNav`。回校结果今天没有任何界面消费方。

**待做落点**（未创建）：

- `packages/web/src/views/BackcheckView.tsx` → `BackcheckView()` 拿到响应后交给 `ResultTable()`（未创建）渲染。
- 数据钩子建议按现有约定落在 `packages/web/src/lib/queries.ts`（`useMutation` + `api.post`），例如 `useBackcheck()`（未创建）。
- 汇总条可复用 `packages/web/src/components/Callout.tsx` 的 `Callout()`：`summary.pass === true` 用 `tone="ok"`，否则 `tone="error"`，正文带 `failCount` / `warnCount`。
- 失败提示复用 `packages/web/src/components/ErrorNote.tsx`，接 `request()` 抛出的 `ApiError`（`packages/web/src/lib/api.ts` L25 起）。

渲染规则（写实现时必须遵守）：

1. 五列：`label` / `expected` / `actual` / `delta` / `verdict`；`verdict` 只用 `ok`、`fail` 两档映射颜色。
2. `label` 兜底：后端可能完全没有这个键，展示前用 `row.label ?? '（未命名）'`。
3. **不能从 `delta` 的字面数字反推 `verdict`**：mm 差值是取整后的文案，50.1 mm 与 49.9 mm 都会显示 `+50 mm`，一个 fail 一个 ok（`tests/unit/backcheck-rows.test.ts` 已钉住这个边界）。
4. 总判定只读 `summary.pass`，不要在界面上重算 `failCount`。

---

## 实测记录

以下均为本机真实输出（2026-12-06）。

### 1. 单测：core 判定 + controller HTTP

```text
$ npx vitest run tests/unit/backcheck-rows.test.ts tests/api/backcheck-controller.test.ts

 RUN  v5.1.2 /Users/sisia-mac/数据/archai-studio

 ✓ tests/unit/backcheck-rows.test.ts (4 tests) 3ms
 ✓ tests/api/backcheck-controller.test.ts (3 tests) 117ms

 Test Files  2 passed (2)
      Tests  7 passed (7)
   Start at  08:37:53
   Duration  569ms
```

`tests/api/backcheck-controller.test.ts` 走的是真实 Nest + Fastify + `configure-app.ts` 的前缀与过滤器，请求路径就是 `/api/v1/backcheck`。

### 2. HTTP：带前缀 / 无前缀 / 空入参

说明：直接 `node packages/api/dist/main.js` 在本机启动全量 `AppModule` 时，进程在 Nest 初始化阶段退出（exit 139），因此 HTTP 实测改为只挂 `BackcheckModule` 的真实 Nest 实例（装配仍调 `configureAppBeforeInit` / `configureAppAfterInit` 同一份代码），监听 `127.0.0.1:4398`。

A 组合法入参：

```text
$ curl -X POST http://127.0.0.1:4398/api/v1/backcheck \
  -H 'content-type: application/json' \
  --data '{"criteria":[{"label":"墙厚","expected":200,"actual":204,"kind":"pct","unit":"mm"},{"label":"层高","expected":3000,"actual":3080,"kind":"abs","unit":"mm"}]}'

HTTP 201
{"rows":[{"label":"墙厚","expected":200,"actual":204,"delta":"+4 mm","verdict":"ok"},{"label":"层高","expected":3000,"actual":3080,"delta":"+80 mm","verdict":"fail"}],"summary":{"pass":false,"failCount":1,"warnCount":0}}
```

B 组无前缀路径（`scripts/smoke-backcheck.mjs` 的写法）：

```text
$ curl -X POST http://127.0.0.1:4398/backcheck -H 'content-type: application/json' \
  --data '{"criteria":[{"label":"墙厚","expected":200,"actual":204,"kind":"pct","unit":"mm"}]}'

HTTP 404
{"error":"Cannot POST /backcheck","code":"error"}
```

C 组空 `criteria`：

```text
$ curl -X POST http://127.0.0.1:4398/api/v1/backcheck -H 'content-type: application/json' \
  --data '{"criteria":[]}'

HTTP 400
{"error":"criteria 不能为空","code":"error"}
```

### 3. 文档引用的路径核对

逐个 `-f` 检查本文出现的 21 个现存路径（`未创建` 的 `BackcheckView.tsx` 单独验不存在）：

```text
OK      docs/backcheck-api.md
OK      packages/api/src/configure-app.ts
OK      packages/api/src/main.ts
OK      packages/api/src/app.module.ts
OK      packages/api/src/modules/backcheck/backcheck.controller.ts
OK      packages/api/src/modules/backcheck/backcheck.module.ts
OK      packages/api/src/modules/backcheck/backcheck.types.ts
OK      packages/api/src/common/http-error.ts
OK      packages/core/src/geometry/backcheck.ts
OK      packages/core/src/geometry/tolerance.ts
OK      packages/core/src/index.ts
OK      packages/web/src/App.tsx
OK      packages/web/src/lib/router.ts
OK      packages/web/src/lib/api.ts
OK      packages/web/src/lib/types.ts
OK      packages/web/src/lib/queries.ts
OK      packages/web/src/components/Callout.tsx
OK      packages/web/src/components/ErrorNote.tsx
OK      scripts/smoke-backcheck.mjs
OK      tests/api/backcheck-controller.test.ts
OK      tests/unit/backcheck-rows.test.ts
MISSING packages/web/src/views/BackcheckView.tsx（符合文档：未创建）
```

### 4. 文档格式

```text
$ npx prettier --check docs/backcheck-e2e.md
Checking formatting...
All matched files use Prettier code style!
```

## 待做与风险

**待做（按链路顺序）**

1. `packages/web/src/views/BackcheckView.tsx`：表单 + `submit()` + `ResultTable()`。
2. `packages/web/src/lib/types.ts`：补 `BackcheckRequest` / `BackcheckResponse`。
3. `packages/web/src/lib/queries.ts`：补 `useBackcheck()` 写操作。
4. `packages/web/src/lib/router.ts` + `App.tsx`：若要独立页面，加路由；否则可作为项目内的一个阶段视图挂载。
5. `scripts/smoke-backcheck.mjs` L7：地址补 `/api/v1`，否则脚本永远 404。

**风险**

- **路径前缀**是当前最确定的一处坑：契约文档标题写 `POST /backcheck`，真实路径是 `/api/v1/backcheck`，照文档直连必 404。
- 控制器只做非空校验：非法 `kind` 会悄悄换成 `abs` 尺子（50 mm），缺 `label` 会让前端拿到 `undefined`，`expected` 非数字直接判 fail 且 `delta` 为 `—`。前端表单最好在提交前自己挡一道，别把错误数据送进去。
- `summary.warnCount` 恒为 0，是占位；等 core 增加 warn 档后，第 5 步的组装和本文都要同步更新。
- 全量 `AppModule` 在本机 `node dist/main.js` 启动失败（exit 139），`npm run start` 能否正常拉起尚未验证；不影响上述接口逻辑的实测结论，但会影响 `scripts/smoke-backcheck.mjs` 的可用性。
