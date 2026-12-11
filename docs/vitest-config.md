# Vitest 配置说明

> 核对时间：2026-12-06。
>
> **结论先行**：本仓库当前只有一套 Vitest 配置 `vitest.config.ts`，**不存在 `vitest.web.config.ts`**。已核对工作树（`find` 排除 `node_modules`）、git 跟踪文件与全部历史（`git log --all -- vitest.web.config.ts` 为空）、相邻 worktree（`wt/` 下仅 `archai`、`tarot`，均无此文件）。因此本文记录的是「单套配置」的真实状态：环境、包含范围，以及为什么没有拆成两套、将来真要拆需要补什么。

## 1. 唯一配置：`vitest.config.ts`

一句话概括：**Node 环境跑 `tests/` 下的 TypeScript 测试，只覆盖后端（api）与核心库（core），前端包 `packages/web` 不参与。**

```ts
plugins: [swc.vite({ module: { type: 'es6' } })]
resolve.alias: '@archai/core' -> packages/core/src/index.ts
test.include: ['tests/**/*.test.ts']
test.environment: 'node'
test.setupFiles: ['tests/setup.ts']
test.coverage: v8, include packages/core/src/**/*.ts, lines 90 / functions 90
```

### 关键配置项与用途

| 配置项                          | 取值                                  | 用途                                                                                                                                                                                                                                                                                                                                       | 改动后的后果                                                                                                                                                    |
| ------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plugins: swc.vite(...)`        | SWC，`module: es6`                    | NestJS 的依赖注入靠装饰器元数据（`design:paramtypes`），Vite 默认的 esbuild 不发射这些元数据；SWC 负责转换并保留，否则 `Test.createTestingModule` 解析 provider 时会失败。`es6` 是为了产出 Vite 能消费的 ESM。                                                                                                                             | 换成默认 esbuild：所有走 Nest DI 的 `tests/api` 用例会在建模块阶段报「无法解析依赖」。                                                                          |
| `resolve.alias['@archai/core']` | 直接指向 `packages/core/src/index.ts` | 测试吃 core 的源码，不必先 `npm run build -w @archai/core`；改一行 core 立刻可测。                                                                                                                                                                                                                                                         | 删掉后测试会按包导出解析，跑之前必须先构建 core；未构建时表现为模块找不到或读到旧产物。                                                                         |
| `test.include`                  | `['tests/**/*.test.ts']`              | 唯一收集范围：`tests/api`（端到端，`@nestjs/testing` + Fastify 起应用）与 `tests/unit`（单元与 parity）。                                                                                                                                                                                                                                  | 放宽到 `**/*.test.ts` 会把 `packages/**` 下的测试也收进来；只收 `.ts` 意味着 `.test.tsx`、`.spec.ts` 不会被跑——新增测试必须放在 `tests/` 且用 `.test.ts` 命名。 |
| `test.environment`              | `'node'`                              | 后端测试需要真实 `fs`、`better-sqlite3` 原生模块和 Nest 运行时；没有 DOM 需求。                                                                                                                                                                                                                                                            | 改成 `jsdom`/`happy-dom` 会让全部后端用例跑在模拟浏览器里，变慢且掩盖「代码是否误用浏览器 API」。                                                               |
| `test.setupFiles`               | `['tests/setup.ts']`                  | 每个 worker 在加载测试文件前创建独立临时目录，写入 `ARCHAI_DATA_DIR`、`ARCHAI_DB`、`ARCHAI_SETTINGS`。原因是 legacy 模块（`server/src/**`）在 import 时就会打开 SQLite：并行 worker 抢同一个 `server/data` 库会 `database is locked`，进而触发 `db.mjs` 里的 `process.exit(1)`，整个测试文件直接失败；同时也保证测试永远不碰用户真实数据。 | 去掉后并行跑会随机出现锁库退出；更危险的是测试可能写进 `server/data` 的真实库。                                                                                 |
| `test.coverage.provider`        | `'v8'`                                | 用 V8 原生覆盖率，无需插桩，速度快。                                                                                                                                                                                                                                                                                                       | 换 `istanbul` 会拖慢，但报告更细；当前无自定义 reporter。                                                                                                       |
| `test.coverage.include`         | `['packages/core/src/**/*.ts']`       | 覆盖率门槛只对 core 生效；api 源码与测试代码不计入。                                                                                                                                                                                                                                                                                       | 把逻辑从 core 挪到 api 会让它从覆盖率分母里消失，等于「绕过门槛」而不是覆盖率变好。                                                                             |
| `test.coverage.thresholds`      | `lines: 90`、`functions: 90`          | `--coverage` 时低于 90% 直接失败；`branches`、`statements` 未设门槛。                                                                                                                                                                                                                                                                      | 调低等于放宽 CI；只加 `lines` 不管 `branches` 时，分支覆盖可能长期偏低而无人发现。                                                                              |

**未显式配置、沿用默认的项**：`globals` 未开启（测试文件都显式 `import { describe, expect, it } from 'vitest'`，已抽查确认）；`pool`/`isolate`、`testTimeout`、`reporters` 均未指定，按 Vitest 默认执行。这些默认值不属于本仓库的契约，升级 Vitest 大版本时需要复核。

## 2. 包含范围

| 目录                                | 类型          | 说明                                                                                                                                           |
| ----------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/api/`                        | 端到端        | 用 `@nestjs/testing` 建 Nest 应用、Fastify 适配器起服务，覆盖项目、agent、massing、backcheck、图片等接口链路；依赖真实 SQLite 与临时数据目录。 |
| `tests/unit/`                       | 单元 / parity | 解析、导出、分类器、面积预算等纯逻辑，以及对 legacy 与 core 两套实现的一致性校验。                                                             |
| `tests/helpers/`、`tests/fixtures/` | 支撑          | 不被 `include` 收集，只作为测试工具与样例数据。                                                                                                |

不包含：`packages/web/src/**`（没有任何测试文件）、`packages/**` 下的测试、`*.spec.ts`、`*.test.tsx`。

## 3. 为什么没有分两套

前端组件测试与后端测试的环境要求是互斥的：前者要 DOM 和 React 转换（`jsdom`/`happy-dom` + `@vitejs/plugin-react`），后者要真实文件系统、原生 SQLite 和 Nest 装饰器元数据。工程上常见做法就是按环境拆两份配置，避免 DOM 全局污染后端测试。

但本仓库暂时不需要第二套，证据是：

- `packages/web/package.json` 只有 `dev`/`build`/`preview`，没有 `test` 脚本；
- `packages/web/vite.config.ts` 只配了 React、Tailwind、`/api` 代理与构建输出，**没有 `test` 块**；
- 仓库里没有任何 `.test.tsx`，`tests/` 内也没有引用 React、jsdom 或 `@archai/web`；
- 依赖里没有 `jsdom`、`happy-dom`、`@testing-library/*`。

也就是说，「两套配置」目前只存在于设想中；`vitest.web.config.ts` 从未被创建过（历史里也没有删除记录）。

## 4. 将来若要加前端测试：拆分的前置条件（未落地）

以下只是拆分配置的必要条件，**不是仓库现状**，不要按此假定文件已存在：

1. 新增 `vitest.web.config.ts`，`environment` 设为 `jsdom` 或 `happy-dom`，并安装对应依赖。
2. `include` 收 `packages/web/src/**/*.test.tsx`，与主配置的 `tests/**` 完全不相交，避免两边重复收集。
3. 加 `@vitejs/plugin-react`（复用 `packages/web/vite.config.ts` 的插件思路），并给 `@archai/core` 配同样的 alias，保证前端测试也直连 core 源码。
4. 可选加 `setupFiles`（如 `@testing-library/jest-dom` 的注册文件），只在 web 配置里生效，不要塞进 `tests/setup.ts`。
5. 根 `package.json` 增加 `test:web: "vitest run -c vitest.web.config.ts"`，与 `test` 分开跑；`verify` 是否纳入由 CI 时长决定。

必须分开而不是合并的原因：主配置是 `node` 环境，没有 `document`/`window`，React 组件测试在下面会直接抛 `ReferenceError`；反过来把 `jsdom` 设成全局，会让现有后端用例全部在模拟 DOM 中运行，既慢又失去「后端代码不依赖浏览器」的保护。

## 5. 运行前提：Node ≥ 22

根 `package.json` 的 `engines.node` 是 `>=22`，这不是建议而是硬性要求，实测差异明显：

- Node 26.12.1：`vitest run` 收 57 个测试文件、383 个用例，全部通过。
- Node 20.20.2（本机默认）：`tests/unit/deepen-export.test.ts` 的 2 个用例失败，子进程报 `Unknown file extension ".ts"`（该脚本直接 import `.ts`，依赖 Node ≥22.18 默认开启的类型剥离）；同时 Vitest 5 的 reporter 在汇总阶段调用 `Map.groupBy` 崩溃，终端只剩一行 `Unhandled Error`，看不到具体失败信息。

因此看到「Failed Tests 2 + Unhandled Error: Map.groupBy is not a function」时，先查 `node -v`，不要误判为配置问题。切到 Node 22+ 再跑即可，例如：

```bash
nvm use 22          # 或 fnm use 22 / brew install node@22
node -v             # 确认 >= 22
npm test
```

## 6. 常用命令

```bash
npm test                                  # vitest run：单次执行后退出，CI/代理用这个
npx vitest run tests/unit/agent-parse.test.ts   # 只跑单个文件
npx vitest run --coverage                 # 触发 core 的 90% 门槛
```

`npm run test:watch` 是 watch 模式，只适合本地交互；自动化流程里不要使用，否则进程不会退出。

## 7. 维护提醒

- 新增后端测试：放 `tests/api` 或 `tests/unit`，文件名以 `.test.ts` 结尾，否则不会被收集。
- 测试若在模块顶层 import 会开库的 legacy 模块，自动继承 `tests/setup.ts` 的临时目录；不要自己改 `ARCHAI_DB` 指向 `server/data`。
- 覆盖率只统计 `packages/core/src`，写测试时别把核心逻辑挪进 api 来「提覆盖率」。
