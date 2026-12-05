# POST /backcheck 接口契约（回校）

按现有实现整理，不引入新设计。实现链：`BackcheckController` 只做「入参非空」校验与响应包装，逐行判定全部交给 `@archai/core` 的 `backcheckRows`。

- 方法 / 路径：`POST /backcheck`
- 请求与响应：`application/json`
- 成功状态码：`201`（Nest 对 `@Post` 的默认值，控制器未加 `@HttpCode` 覆盖）
- 响应顺序：与请求 `criteria` 顺序一一对应

## 请求体

```ts
interface BackcheckRequest {
  criteria: BackcheckCriterion[];
}
```

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `criteria` | `BackcheckCriterion[]` | 是 | 判据数组，不能为空；顺序即结果顺序 |

`criteria` 每项：

```ts
interface BackcheckCriterion {
  label: string;
  expected: number;
  actual: number;
  kind: 'pct' | 'abs';
  unit: string;
}
```

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `label` | `string` | 是 | 复核项名称，原样回填到 `rows[].label` |
| `expected` | `number` | 是 | 期望值；`kind: "abs"` 时按毫米（mm）传入 |
| `actual` | `number` | 是 | 实测值；`kind: "abs"` 时按毫米（mm）传入 |
| `kind` | `'pct' \| 'abs'` | 是 | 选择容差尺，见下表 |
| `unit` | `string` | 是 | 只用于生成 `delta` 文案的单位，不参与判定 |

`kind` 的判定口径（常量写死在 core）：

| 取值 | 使用的尺子 | 容差 |
| --- | --- | --- |
| `pct` | `withinPct(actual, expected, 5)` | 5%（百分数语义，不是 0.05） |
| `abs` | `withinAbs(actual, expected, 50)` | 50 mm |

判定阈值是代码内常量，请求无法覆盖。

## 响应体

```ts
interface BackcheckResponse {
  rows: BackcheckRow[];
  summary: BackcheckSummary;
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `rows` | `BackcheckRow[]` | 逐行结论，长度与顺序同 `criteria` |
| `summary` | `BackcheckSummary` | 总判定与计数 |

`rows` 每项：

```ts
interface BackcheckRow {
  label: string;
  expected: number;
  actual: number;
  delta: string;
  verdict: 'ok' | 'fail';
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `label` | `string` | 原样取自请求 |
| `expected` | `number` | 原样取自请求 |
| `actual` | `number` | 原样取自请求 |
| `delta` | `string` | `actual - expected` 的带符号、带单位文案（实测形如 `+4 mm`）；数值不可度量时为 `—` |
| `verdict` | `'ok' \| 'fail'` | 当前实现的实际类型只有这两值，见下节 |

`summary`：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `pass` | `boolean` | 总判定，等价于 `failCount === 0` |
| `failCount` | `number` | `verdict === 'fail'` 的行数 |
| `warnCount` | `number` | 警告行数，当前恒为 `0`（占位计数，core 尚无 warn 档） |

## verdict 的三种取值

契约上预留三档，但**当前代码只会产出前两档**（`BackcheckRow['verdict']` 的类型就是 `'ok' | 'fail'`）：

| 取值 | 含义 | 当前是否会出现 |
| --- | --- | --- |
| `ok` | 该行在容差内：`pct` 未超 5%，或 `abs` 未超 50 mm | 会 |
| `fail` | 该行超出容差，或数值无法度量（`NaN` / `Infinity`，沿用 tolerance 的「量不出来」语义） | 会；此时 `delta` 为 `—` |
| `warn` | 预留的警告档：只计数、不阻断总判定 | **不会**。core 还没有 warn 档，`warnCount` 是等 warn 落地后再填的占位，现阶段恒为 0 |

读取响应时不要按「三种取值都可能出现」写分支；`warn` 目前不可达，等 core 增加该档后本契约再更新。

## 400 的四种情况（实测只有第一种成立）

控制器全程只有一处校验：

```ts
if (!body || !Array.isArray(body.criteria) || body.criteria.length === 0) {
  throw badRequest('criteria 不能为空');
}
```

所以下面四种输入里，只有第 1 种会返回 400；第 2–4 种控制器不拦，一律 201，并按 core 的默认行为静默降级。以下状态码与响应体均为真实 Nest 实例（`BackcheckModule` + 全局前缀与错误过滤器）的实测结果。

| # | 情况 | 实际状态码 | 实际行为 |
| --- | --- | --- | --- |
| 1 | `criteria` 为空 | **400** | 抛 `HttpError(400)`，报文 `criteria 不能为空` |
| 2 | 缺 `label` | 201 | 不校验；`rows[].label` 为 `undefined`，JSON 序列化时整个键消失 |
| 3 | `expected` 非数字 | 201 | 不校验；`Number.isFinite` 为假 → 该行 `fail`、`delta` 为 `—`，`expected` 原样回显 |
| 4 | `kind` 非法 | 201 | 不校验；`kind === 'pct'` 为假，一律走 `abs` 尺子（50 mm） |

### 1. criteria 为空 → 400

请求体片段：

```json
{ "criteria": [] }
```

预期响应（400）：

```json
{ "error": "criteria 不能为空", "code": "error" }
```

同一条 `if` 还覆盖另外两种输入：请求体缺失（`!body`）、`criteria` 缺失或不是数组（`{}`、`{ "criteria": "x" }`），三者报文与上面完全相同。

### 2. 缺 label → 201（不是 400）

请求体片段：

```json
{ "criteria": [{ "expected": 200, "actual": 204, "kind": "pct", "unit": "mm" }] }
```

预期响应（201）：

```json
{
  "rows": [{ "expected": 200, "actual": 204, "delta": "+4 mm", "verdict": "ok" }],
  "summary": { "pass": true, "failCount": 0, "warnCount": 0 }
}
```

`label: undefined` 被 `JSON.stringify` 丢弃，行里没有 `label` 键。按 `BackcheckRow` 类型读会得到 `undefined`，前端拼展示文案前必须兜底，否则会渲染出 `undefined`。

### 3. expected 非数字 → 201，判 fail

请求体片段：

```json
{ "criteria": [{ "label": "墙厚", "expected": "abc", "actual": 204, "kind": "pct", "unit": "mm" }] }
```

预期响应（201）：

```json
{
  "rows": [{ "label": "墙厚", "expected": "abc", "actual": 204, "delta": "—", "verdict": "fail" }],
  "summary": { "pass": false, "failCount": 1, "warnCount": 0 }
}
```

`withinPct` / `withinAbs` 的第一道判断是 `Number.isFinite`，非数字直接判 `false`；`formatDelta` 同判据返回 `—`。数字字符串（如 `"200"`）同样判 `fail`，不会被隐式转成数字。`actual` 非数字时行为对称。

### 4. kind 非法 → 201，按 abs 判

请求体片段：

```json
{ "criteria": [{ "label": "墙厚", "expected": 200, "actual": 260, "kind": "foo", "unit": "mm" }] }
```

预期响应（201）：

```json
{
  "rows": [{ "label": "墙厚", "expected": 200, "actual": 260, "delta": "+60 mm", "verdict": "fail" }],
  "summary": { "pass": false, "failCount": 1, "warnCount": 0 }
}
```

core 只判断 `criterion.kind === 'pct'`，其余取值（`"foo"`、`""`、缺省）全部落到 `withinAbs(actual, expected, 50)`。若这组数恰好落在 50 mm 内，会得到 `verdict: "ok"`——非法 `kind` 不报错，只会悄悄换尺子，这是本组里最危险的一种。

### 其余已确认的边界

- `criteria` 里有 `null` 项：`backcheckRows` 读 `criterion.kind` 抛 `TypeError`，不是 `HttpError`，实测 500，响应 `{ "error": "服务器内部错误", "code": "internal" }`。
- `unit` 类型不对（如数字 `3`）：不校验，`formatDelta` 内部 `String(unit)` 后直接拼进文案，实测 `"+4.00 3"`，仍是 201。
- 请求体不是合法 JSON：由框架解析层返回 400，报文与 `criteria 不能为空` 不同，不属于控制器逻辑。

## 示例

请求：

```json
{
  "criteria": [
    { "label": "墙厚", "expected": 200, "actual": 204, "kind": "pct", "unit": "mm" },
    { "label": "层高", "expected": 3000, "actual": 3080, "kind": "abs", "unit": "mm" }
  ]
}
```

响应（201）：

```json
{
  "rows": [
    { "label": "墙厚", "expected": 200, "actual": 204, "delta": "+4 mm", "verdict": "ok" },
    { "label": "层高", "expected": 3000, "actual": 3080, "delta": "+80 mm", "verdict": "fail" }
  ],
  "summary": { "pass": false, "failCount": 1, "warnCount": 0 }
}
```

## 其他行为

- `rows` 顺序与 `criteria` 一致；core 返回新数组，不修改入参。
- `actual` 为 `NaN` / `Infinity` 时判定为 `fail`、`delta` 为 `—`；该值经 JSON 序列化后 `actual` 字段会变成 `null`（JSON 不支持这两个数值）。
- 单行 `fail` 就使 `summary.pass` 为 `false`；没有 `warn` 参与总判定的路径。
