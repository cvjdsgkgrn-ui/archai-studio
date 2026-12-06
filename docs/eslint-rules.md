# ESLint 规则说明

配置来源：`eslint.config.mjs`（flat config）。实测依赖版本：ESLint 10.16.0、typescript-eslint 8.74.0、@eslint/js 10.0.1、eslint-plugin-boundaries 7.4.5。

本文只写**实际生效**的东西，规则条数取自 `npx eslint --print-config`，运行结果取自真实执行，不是从配置文件推断出来的设计意图。

## 结论先说

`npm run lint:arch` 实际执行的是：

```bash
eslint packages --max-warnings=0
```

它做三件事：

1. **通用正确性**：`@eslint/js` recommended + `typescript-eslint` recommended（不含类型感知规则）。
2. **分层依赖**：`boundaries/dependencies`，强制 core → api → web 单向依赖。
3. **core 纯净度**：只对 core 生效的 `no-restricted-imports`，禁 Node IO、框架、上层包、Nest 生态。

所有生效规则都是 error 级。配置文件里没有任何 warn 级规则，所以 `--max-warnings=0` 当前不会额外拦住什么；它是给"以后有人加了 warn 规则"预留的硬闸，加了之后 warning 一样会让 `verify` 挂。

## 1. 命令与扫描范围

| 命令                                   | 实际行为                                                         |
| -------------------------------------- | ---------------------------------------------------------------- |
| `npm run lint:arch`                    | `eslint packages --max-warnings=0`，只检查不改文件               |
| `npx eslint packages --max-warnings=0` | 同上，等价                                                       |
| `npm run verify`                       | `typecheck` → `lint:arch` → `knip` → `test` 串行，任一失败即中断 |

实测（2026-12-06，本机 `npx eslint packages --max-warnings=0 -f json`）：

- 被检查文件 **192 个**：api 108、core 57、web 27；扩展名 `.ts` 171、`.tsx` 21。
- 错误 0、警告 0，退出码 0。

范围边界（容易误判的地方）：

- **只看 `packages/`。** 这是 CLI 参数决定的，不是 `ignores`：`tests/`、`scripts/`、`desktop/`、`bridge/`、`docs/` 一律不参与 `lint:arch`。root 的 `eslint.config.mjs` 本身也不在范围内。
- `ignores` 里的 `server/**`、`client/**`、`test/**`、`apps/**` 在仓库根目录已不存在（历史路径），留着不影响行为。注意写的是 `test/` 而不是 `tests/`：`tests/` 不在 `ignores` 里，它是被 CLI 范围排除的。
- `packages/web/vite.config.ts` 会被检查（它匹配 `packages/**/*.ts`），但它不属于任何一个 boundaries element，见第 3 节。

## 2. 配置层叠（按数组顺序，后面的覆盖前面的）

| #   | 段                                                      | 作用范围           | 内容                                                                          |
| --- | ------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------- |
| 1   | `ignores`                                               | 全局               | dist、node_modules、server、client、test、desktop、bridge、outbox、docs、apps |
| 2   | `js.configs.recommended`                                | 全部被检查文件     | ESLint 核心 recommended                                                       |
| 3   | `...tseslint.configs.recommended`                       | 全部               | 3 段：换 TS parser、关掉与 TS 冲突的核心规则、开 TS recommended               |
| 4   | `files: packages/**/*.ts,tsx`                           | packages 下 TS/TSX | boundaries 插件 + settings + 3 条规则                                         |
| 5   | `files: packages/api/src/modules/attachment/pdftext.ts` | 单文件             | `no-control-regex: off`                                                       |
| 6   | `files: packages/core/src/**/*.ts`                      | 仅 core            | `no-restricted-imports`                                                       |

第 3 段的内部结构值得单独记一下，它解释了为什么很多"经典 ESLint 规则"在这里看不到：

- `typescript-eslint/base`：把 parser 换成 TS parser（**无类型信息**，没有 project service）。
- `typescript-eslint/eslint-recommended`：23 条微调，其中 **19 条显式 off**，把 TS 自己能查、ESLint 查了会误报的核心规则让出去。
- `typescript-eslint/recommended`：23 条规则，其中 3 条是 off（`no-array-constructor`、`no-unused-expressions`、`no-unused-vars`），因为同名规则由 `@typescript-eslint/*` 版本接管。

## 3. boundaries：架构边界

设置（只对 `packages/**/*.ts,tsx` 生效）：

```js
'boundaries/include': ['packages/**/*.ts', 'packages/**/*.tsx'],
'boundaries/elements': [
  { type: 'core', pattern: 'packages/core/src/**', partialMatch: false },
  { type: 'api',  pattern: 'packages/api/src/**',  partialMatch: false },
  { type: 'web',  pattern: 'packages/web/src/**',  partialMatch: false },
],
```

`partialMatch: false` 表示路径必须整段匹配，`packages/core/src/foo/bar.ts` 算 core，`packages/core/tests/x.ts` 不算。

规则 `boundaries/dependencies` 配了 `default: 'disallow'`，只有下面这些方向是放行的（读法：行 = 谁 import，列 = 被 import 的层）：

| from \ to | core | api | web |
| --------- | ---- | --- | --- |
| **core**  | ✅   | ❌  | ❌  |
| **api**   | ✅   | ✅  | ❌  |
| **web**   | ✅   | ❌  | ✅  |

也就是：

- core 只能依赖 core，不许反向依赖 api/web。
- api 可以依赖 core 和 api，**不许依赖 web**。
- web 可以依赖 core 和 web，**不许依赖 api**——注释里那句"web 只许走 HTTP 客户端"就是靠这条落地的：绕过 HTTP 直接 import `@archai/api` 会报错。
- 任何未写进 policy 的组合，靠 `default: disallow` 兜底报错。

一条实际的边界：`boundaries/include` 限制了参与分析的路径集合，所以 `packages/web/vite.config.ts` 这类包级配置文件虽然在 lint 范围内，但不会被归类成 core/api/web 之一，`boundaries/dependencies` 对它没有约束力。目前它零问题通过。

## 4. 仓库自己写的规则（逐条）

### 4.1 `@typescript-eslint/no-explicit-any: 'error'`

与 typescript-eslint recommended 的默认值完全一致（已核对：recommended 里就是 `"error"`）。显式写出来是**钉住**：上游万一调整默认级别，这里仍然拦。

### 4.2 `@typescript-eslint/no-unused-vars`

recommended 里是裸 `'error'`（默认不认 `_` 前缀），这里覆盖成 4 个选项：

```js
[
  'error',
  {
    argsIgnorePattern: '^_',
    varsIgnorePattern: '^_',
    caughtErrorsIgnorePattern: '^_',
    ignoreRestSiblings: true,
  },
];
```

语义：`_` 前缀 = "有意不用"，参数、变量、catch 到的错误都适用；`ignoreRestSiblings` 专为解构丢字段而设（`const { apiKey: _x, ...rest } = s` 里的 `_x` 不报）。没加 `^_` 前缀的未使用变量照样报错——这不是关规则，只是给了个逃生口。

### 4.3 `no-restricted-imports`（仅 core）

只在 `packages/core/src/**/*.ts` 生效，4 组禁止模式：

| 禁止 import                                             | 报错文案                        | 意图                 |
| ------------------------------------------------------- | ------------------------------- | -------------------- |
| `node:*`、`fs`、`path`、`http`、`https`、`crypto`       | core 必须是纯函数层，不碰 IO    | 不碰运行时 IO        |
| `@nestjs/*`、`react`、`react-dom`、`fastify`、`express` | core 不依赖框架                 | 纯算法层不带框架     |
| `@archai/api`、`@archai/web`                            | core 不许反向依赖上层           | 与 boundaries 双保险 |
| `@nestjs/swagger`、`nestjs-zod`、`class-validator`      | core 用原生 zod，不绑 Nest 生态 | 校验库只认 zod       |

**这是黑名单，不是白名单。** 实测语义要注意两个不对称：

- `node:os`、`node:stream`、`node:child_process` 会被 `node:*` 拦住；
- 但裸写的 `os`、`stream`、`buffer`、`url`、`child_process` 不在任何 group 里，**拦不住**。

换句话说 core 的纯度目前只覆盖了最常用的几个内置模块。要收紧就得把这些裸名补进 `group`，或者改成基于 `node:` 前缀的完整规则（本次不动配置）。

### 4.4 `no-control-regex: off`（仅 pdftext.ts）

单文件豁免：`packages/api/src/modules/attachment/pdftext.ts` 要按字节匹配 PDF/DOCX 里的控制字符，这是格式决定的，不是正则笔误。已核对该文件的 `no-control-regex` 为 `0`（off），其他文件的 `no-control-regex` 仍是 `2`（error）。

## 5. 生效规则的数量与构成

以 `--print-config` 实测为准（注意 print-config 输出是数字级别，`0/1/2`，不是 `"off"/"warn"/"error"`）：

| 文件                         | 规则条目 | error  | off | error 构成                                            |
| ---------------------------- | -------- | ------ | --- | ----------------------------------------------------- |
| `packages/core/src/index.ts` | 93       | **71** | 22  | ESLint 核心 50 + @typescript-eslint 20 + boundaries 1 |
| `packages/api/src/config.ts` | 92       | **70** | 22  | ESLint 核心 49 + @typescript-eslint 20 + boundaries 1 |

core 比 api 多出来的唯一一条是 `no-restricted-imports`（api 侧该键完全不存在，不是 off）。

被关掉的 22 条（全部是 ESLint 核心规则，来自 typescript-eslint 的两个段）：

```text
constructor-super, getter-return, no-array-constructor, no-class-assign, no-const-assign,
no-dupe-args, no-dupe-class-members, no-dupe-keys, no-func-assign, no-import-assign,
no-new-native-nonconstructor, no-new-symbol, no-obj-calls, no-redeclare, no-setter-return,
no-this-before-super, no-undef, no-unreachable, no-unsafe-negation, no-unused-expressions,
no-unused-vars, no-with
```

其中 3 条（`no-array-constructor`、`no-unused-expressions`、`no-unused-vars`）是"换了 `@typescript-eslint/` 同名版本继续开"，不是真的不管；其余 19 条交给 TS 编译器。

20 条 `@typescript-eslint` 规则（全部 error）：

```text
ban-ts-comment, no-array-constructor, no-duplicate-enum-values, no-empty-object-type,
no-explicit-any, no-extra-non-null-assertion, no-misused-new, no-namespace,
no-non-null-asserted-optional-chain, no-require-imports, no-this-alias,
no-unnecessary-type-constraint, no-unsafe-declaration-merging, no-unsafe-function-type,
no-unused-expressions, no-unused-vars, no-wrapper-object-types, prefer-as-const,
prefer-namespace-keyword, triple-slash-reference
```

## 6. `lint:arch` 检查什么、不检查什么

**检查**：

- 语法层面的硬错误与 recommended 级 bug 模式（`no-dupe-keys`、`no-fallthrough`、`no-constant-condition`、`no-loss-of-precision`、`no-control-regex` 等 50 条核心规则）。
- TS 常见坑：`any`、未使用变量、`namespace`、`require`、`@ts-ignore`、空对象类型、`Function` 类型等 20 条。
- 包之间的依赖方向与 core 的 IO/框架禁令（1 条 boundaries + core 侧 1 条 `no-restricted-imports`）。

**不检查**（这些得靠别的脚本，别指望 `lint:arch`）：

| 不检查                                                                              | 由谁负责                                                                                |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 类型正确性                                                                          | `npm run typecheck`（`tsc -b packages/core packages/api`）                              |
| 类型感知规则（`no-floating-promises`、`no-unsafe-*`、`consistent-type-imports` 等） | 没开 type-aware linting，谁都不管；`any` 覆盖率另有 `coverage:any`                      |
| 代码风格 / 换行 / 引号                                                              | Prettier（`.prettierrc.json`），提交时 `lint-staged` 跑 `prettier --write`              |
| 未使用的导出、未使用的依赖                                                          | `npm run knip`                                                                          |
| `tests/`、`scripts/`、`desktop/`、`bridge/`、`docs/`                                | 不在 CLI 范围；其中 desktop/bridge/docs 另在 `ignores` 里，`scripts/` 只靠 CLI 范围排除 |
| 运行行为 / 单测                                                                     | `npm run test`                                                                          |

两个值得知道的空白：

1. **`no-undef` 是 off 的。** 拼错的标识符 ESLint 不报，只能靠 TS。而 `typecheck` 只覆盖 core 和 api，web 的类型检查取决于 `packages/web` 自己的脚本（本次未核对该包脚本），所以 web 侧"既无 `no-undef` 又无兜底 tsc"的可能性是存在的。
2. **类型感知规则一条都没开。** 这是有意的（不带 project service，速度快），代价是 async 相关的高价值规则全部缺席。

## 7. 自查命令

```bash
# 看某个文件最终生效的规则（唯一权威，别靠读配置猜）
npx eslint --print-config packages/core/src/index.ts | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).rules;console.log(Object.entries(r).filter(([,v])=>(Array.isArray(v)?v[0]:v)!==0).map(([k])=>k).sort().join("\n"))})'

# 跑一遍真实检查
npm run lint:arch

# 想知道某个文件到底进没进检查范围
npx eslint packages --max-warnings=0 -f json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{console.log(JSON.parse(s).length,"files")})'
```

## 8. 实测记录

```text
$ npx eslint packages --max-warnings=0
EXIT=0

$ npx eslint packages --max-warnings=0 -f json
被 lint 的文件数: 192
按包分布: {"api":108,"core":57,"web":27}
扩展名分布: {"ts":171,"tsx":21}
错误总数: 0  警告总数: 0
```

```text
$ npx eslint --print-config packages/core/src/index.ts
core 生效规则数: 93  → error 71 / off 22
只对 core 生效：no-restricted-imports=[2,{...4 组 patterns...}]

$ npx eslint --print-config packages/api/src/modules/attachment/pdftext.ts
pdftext.ts no-control-regex: [0]
```

## 9. 改动须知

- 本文只描述现状。要改规则请改 `eslint.config.mjs`，改完回来同步本文的条数与矩阵。
- 新增一条 warn 级规则等于**新增一个会让 `npm run verify` 挂掉的点**（`--max-warnings=0`）。
- 新增 element 类型（比如 `packages/shared`）必须同时补 `boundaries/elements` 和 `policies`，否则 `default: disallow` 会把它当非法目标。
