# 错误信封 `toEnvelope` 使用盘点

统计口径固定为下面这一条命令，范围只有 `packages/api/src`（不含 `tests/`、`client/`、其它子包）：

```bash
grep -rn "toEnvelope" packages/api/src | head -10
```

## 一、统计输出（原样）

```text
packages/api/src/common/api-exception.filter.ts:7:import { ApiError, toEnvelope } from './error-envelope.js';
packages/api/src/common/api-exception.filter.ts:14:    // 业务异常：code/field/detail 由 toEnvelope 决定，status 用异常自带的。
packages/api/src/common/api-exception.filter.ts:16:      reply.status(err.status).send(toEnvelope(err));
packages/api/src/common/error-envelope.ts:59:export function toEnvelope(err: unknown): ApiErrorEnvelope {
```

当前共 4 条命中，`head -10` 没有发生截断。

## 二、四处命中分别是什么

| 位置 | 性质 | 上下文 |
| --- | --- | --- |
| `api-exception.filter.ts:7` | import | 从同目录 `error-envelope.js` 同时引入 `ApiError` 与 `toEnvelope`，说明两者在该文件里配套使用。 |
| `api-exception.filter.ts:14` | 注释 | 写死了这段代码的分工：信封里的 `code / field / detail` 全部交给 `toEnvelope`，HTTP 状态码不交给它，而是用 `ApiError` 实例自带的 `status`。 |
| `api-exception.filter.ts:16` | **唯一真实调用** | `ApiExceptionFilter.catch()` 的 `ApiError` 分支。先 `instanceof ApiError` 收窄，再 `reply.status(err.status).send(toEnvelope(err))`。先收窄是必要的：`toEnvelope` 对非 `ApiError` 一律折成 500 语义的 `internal`，不能拿它决定状态码。 |
| `error-envelope.ts:59` | 函数定义 | 定义本身，不是调用点。它只做类型收窄 + 字段白名单：`ApiError` 透出 `code/message`（`field/detail` 仅在 `!== undefined` 时加），其它一切输入返回 `{ code: 'internal', message: 'Internal error' }`，堆栈只进日志。 |

结论：全仓只有 **1 个调用点、1 个使用方**（`ApiExceptionFilter`）。

## 三、这个唯一调用点在真实链路上的位置（关键）

`configure-app.ts:37` 的注册顺序是：

```ts
app.useGlobalFilters(new ApiExceptionFilter(), new LegacyShapeExceptionFilter());
```

Nest 的全局过滤器按**倒序**匹配（后注册的先执行），而 `LegacyShapeExceptionFilter` 是 `@Catch()` 全捕获且每条分支都直接 `send`、不向下传递。因此运行时实际生效的是 legacy 过滤器，`ApiExceptionFilter` 的 `ApiError` 分支**当前不可达**。

已核对 `@nestjs/core` 源码确认这条链：`external-exception-filter-context.js` 的 `create()` 对 filters 调用 `.reverse()`；`external-exceptions-handler.js` 的 `invokeCustomFilters()` 只调用第一个命中的过滤器，不会继续下传。两个过滤器都是 `@Catch()`，所以永远只有 legacy 那个被执行。

连带后果：现在即使有代码 `throw new ApiError(...)`，也会被 legacy 过滤器按 `err.status` 字段处理，输出 `{ error: <message 字符串>, code: <code> }`，而不是 `{ error: { code, message, field?, detail? } }`。`toEnvelope` 的 `field/detail` 能力目前没有任何生产出口。

## 四、该用但没用的地方

按「离生效链路由近到远」排序：

1. **`common/legacy-exception.filter.ts:50-54`** —— 真正在跑的唯一错误出口，手写 `{ error, code, details? }`。它绕开了 `toEnvelope`，所以线上错误响应根本走不到信封。不能直接替换：前端所有提示读的是 `body.error` 字符串，e2e 也断言它是字符串（`configure-app.ts:28-36` 与过滤器头注释都写明了这一点），换形状属于破坏性契约变更。
2. **`common/api-exception.filter.ts:23`** —— `HttpException` 分支手写 `` `http_${status}` `` 信封。这里不是「忘了用」，而是 `toEnvelope` 只认 `ApiError`，`HttpException` 进去会被降级成 `internal`，所以用不了。要统一必须先扩展入参类型或先包成 `ApiError`，这会动契约，不在本次范围内。
3. **`common/api-exception.filter.ts:29`** —— 未知异常兜底，与 `error-envelope.ts:66` 的返回**逐字重复**（同 `code`、同 `message`）。这一处可以直接改成 `reply.status(500).send(toEnvelope(err))`，是风险最低的一处收敛，能消掉一个文案漂移点。
4. **控制器里 `@Res()` 直写错误**：
   - `modules/attachment/attachment.controller.ts:54`、`:64` —— `{ error: '附件文件已丢失', code: 'error' }`
   - `modules/image/image.controller.ts:60` —— `{ error: '图片文件已丢失', code: 'error' }`

   命中原因：用了 `@Res()` 直接 `send`，异常根本没进过滤器；且 `code: 'error'` 不在 `ERROR_CODES` 里，既不是信封也不是 legacy 的稳定 code。该走 `throw new ApiError(ERROR_CODES.not_found, ...)`，但前提是先解决第 1 条，否则抛出去仍然落到 legacy 形状。
5. **Fastify 层、Nest 过滤器之外**：
   - `common/localhost-guard.ts:96` —— `onRequest` 钩子里 `403 { error: reason, code: 'forbidden_host' }`
   - `modules/static/mount-static.ts:97`、`:103`、`:125` —— 通配路由里 `404 { error: '...', code: 'not_found' }`

   这些请求不经过 Nest 异常管道，永远到不了 `toEnvelope`。若将来要统一，只能在钩子/路由内直接构造信封；其中 `mount-static` 的 `not_found` 与 `ERROR_CODES.not_found` 同名但形状不同（`error` 是字符串），最容易被误判成「已经统一」。
6. **业务层整体** —— `packages/api/src` 里 `throw new HttpError` 共 29 处、`throw new ApiError` **0 处**（按文件：attachment 8、ai 6、project 4、zoning 3、massing 3、case 2、package 1、memo 1、image 1）。也就是说信封的 `field/detail` 在生产代码里没有任何调用方。

## 五、口径边界

- 只统计 `packages/api/src`；`tests/api/error-envelope.test.ts`、`tests/unit/error-envelope-codes.test.ts`、`tests/api/api-exception-filter.test.ts` 里的调用不在本次统计内。
- `grep` 是字面量匹配：别名导入、解构引用、字符串拼接都不会命中。
- 本次只新建本文件，没有改动任何源码、测试或计数文档。
