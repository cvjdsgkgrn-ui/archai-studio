# API 错误码对照表

本文档描述 `packages/api/src/common/error-envelope.ts` 中 `ERROR_CODES` 的全部错误码，以及前端 `packages/web/src/lib/api.ts`、`packages/web/src/components/ErrorNote.tsx` 的现有处理方式。

约定：**调用方只按 `error.code` 分支，不解析 `message` 文案。**

## 目标信封形状

```json
{
  "error": {
    "code": "not_found",
    "message": "图纸不存在",
    "field": "zoningId",
    "detail": { "id": 42 }
  }
}
```

- `code`：必填，稳定可判别，供程序分支。
- `message`：面向人，可直接展示，但不可作为程序判断依据。
- `field`：仅字段级校验失败时出现。
- `detail`：可选，结构化补充信息。
- 堆栈与原始异常信息只进日志，不进响应。

## ERROR_CODES 全量对照

`ERROR_CODES` 共 4 个 code，下表逐一覆盖：

| code | HTTP status | 何时使用 | 前端如何处理 |
| --- | --- | --- | --- |
| `invalid_input` | 400 | 请求参数、路径参数或请求体校验失败。用 `field` 指出具体字段，用 `detail` 携带结构化原因（如允许值列表）。 | `api.ts` 收到非 2xx 后抛出前端自己的 `ApiError`，`status = 400`、`code = 'invalid_input'`；`ErrorNote` 原样显示后端 message，并在右侧附 `HTTP 400`，红色样式。当前没有按 code 的专门分支，页面可直接用该 code 定位表单字段做高亮。 |
| `not_found` | 404 | 按 id / 路径查不到目标资源：图纸、体量模型、图片、附件等。 | 同样抛 `ApiError`，`ErrorNote` 显示 message 与 `HTTP 404`。当前无专门分支；若视图需要“资源已删除/不存在”的空态，应捕获该 code 切空态，而不是只弹一条错误。 |
| `conflict` | 409 | 与现有状态冲突：唯一键或重复创建、版本/并发写入冲突、当前状态不允许的操作。 | 抛 `ApiError` 并显示 message 与 `HTTP 409`，红色样式。语义上适合提示“刷新后重试”或“改名后重试”，但目前未做分支，统一按原文展示。 |
| `internal` | 500 | 兜底码：任何非 `ApiError` 的未预期异常由 `toEnvelope` 折成此码，message 固定为 `Internal error`。业务代码不应主动抛它，需要 500 时让异常自然冒泡。 | 显示 `Internal error` 与 `HTTP 500`。真实原因只出现在服务端日志（`[api-error]`），前端不展示堆栈；用户侧提示稍后重试或查看服务日志。 |

### HTTP 状态的确定规则

1. `new ApiError(code, message, { status })` 显式传入 `status` 时，以传入值为准。
2. 未传时查 `DEFAULT_STATUS`，即上表的 400 / 404 / 409 / 500。
3. code 未登记在 `DEFAULT_STATUS` 时**一律回退 400**，避免把调用方错误误报成服务端故障。

因此新增 code 时必须同步登记 `DEFAULT_STATUS`，否则它会静默变成 400。

## 运行时还会出现的其他 code

`ERROR_CODES` 不是运行时的全集。以下三类 code 会实际到达前端：

| code | HTTP status | 何时使用 | 前端如何处理 |
| --- | --- | --- | --- |
| `http_<status>` | 原状态码，如 `http_400`、`http_404` | `ApiExceptionFilter` 对 Nest 内置 `HttpException`（ValidationPipe、Nest 抛出的 NotFound 等）生成，形如 `http_${status}`，状态码保持不变。 | `api.ts` 原样读取 `code`；`ErrorNote` 只显示 message 与状态码，不做分支。 |
| `offline` | 0（无 HTTP 响应） | 纯前端本地生成：`fetch` 本身失败（非 `AbortError`），代表连不上本地服务，不是后端返回的 code。 | `ErrorNote` 识别 `code === 'offline'`，改为琥珀色提示框（其余错误为红色），提示文案由 `OFFLINE_HINT` 给出。 |
| `error` | 随响应状态 | 两处兜底：前端 `ApiError` 在响应未带 `code` 时的默认值；legacy 过滤器在 4xx 且异常无 `code` 时的兜底值。 | 与普通错误一致显示 message 与状态码，无专门分支。 |

另外，`new ApiError()` 接受任意字符串 code（未登记时状态回退 400），所以 code 空间在运行时是开放的，上表只是当前已知集合。

## 现状：信封目前不是线上真实响应

`configure-app.ts` 同时注册了两个 `@Catch()` 全局过滤器：

```ts
app.useGlobalFilters(new ApiExceptionFilter(), new LegacyShapeExceptionFilter());
```

Nest 的全局过滤器按**倒序**匹配，后注册的先执行。`LegacyShapeExceptionFilter` 最后注册、优先级最高且全捕获，因此**当前所有异常都由它处理**，线上响应实际是 legacy 形状：

```json
{ "error": "图纸不存在", "code": "not_found", "details": { } }
```

对照影响：

- `ApiExceptionFilter` 与 `toEnvelope` 目前处于待命状态，目标信封 `{ error: { code, message } }` 不会发到前端。
- 前端读取的正是 `body.error`（字符串）与 `body.code`，所以 code 仍能正确到达并分支；但 `field` 与 `detail` 会被 legacy 过滤器丢弃。
- 未知异常在 legacy 下返回 `message = '服务器内部错误'`、`code = 'internal'`、状态 500，而不是 `Internal error`。
- 若直接把 legacy 过滤器摘掉、只留 `ApiExceptionFilter`，前端会把 `body.error` 解析成对象，`ErrorNote` 显示 `[object Object]`，且 `code` 丢失。迁移时必须先改前端读取 `error.code` / `error.message`，并跑 e2e（现有大量用例断言 `body.error` 是字符串）。

## 使用约束

1. 只按 `code` 分支，不匹配 message 文案。
2. 不主动抛 `internal`；它只用于兜底。
3. `field` / `detail` 只在 `ApiError` 上生效，且当前会被 legacy 过滤器丢弃，接入前不要依赖。
4. 不把原始异常 message、堆栈、SQL 或内部路径写进 `detail`。
5. 新增 code 必须同步 `DEFAULT_STATUS` 与本文档。
