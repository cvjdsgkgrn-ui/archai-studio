# knip 配置说明（死代码 / 未引用检查）

`knip.config.js` 做一件事：把 knip 的扫描范围钉死在 `packages/*` 新架构上，让 CI 对"新增了但没人用的导出"直接判红。执行入口是 `npm run knip`（knip `^6.49.0`），并排在 `npm run verify` 的 `typecheck → lint:arch → knip → test` 链里。

## 一、workspace 怎么划分

划分的第一层来源不是 `knip.config.js`，而是根 `package.json`：

```json
"workspaces": ["packages/*"]
```

knip 按 npm workspaces 发现四个 workspace：根 `archai-studio`（`.`）、`@archai/core`、`@archai/api`、`@archai/web`，再用 `knip.config.js` 的 `workspaces` 字段按目录下配置规则。没进 npm workspaces 的目录，knip 不会凭空纳入。

| workspace       | entry        | project                             | 额外配置                        |
| --------------- | ------------ | ----------------------------------- | ------------------------------- |
| `.`（根）       | `[]`         | `[]`                                | 无                              |
| `packages/core` | 未写，走默认 | `src/**/*.ts`                       | 无                              |
| `packages/api`  | 未写，走默认 | `src/**/*.ts`                       | `ignoreExportsUsedInFile: true` |
| `packages/web`  | 未写，走默认 | `src/**/*.{ts,tsx}`、`src/**/*.css` | 无                              |

两个字段的分工：

- `project`：哪些文件"进入分析"。它既是未引用文件的候选集，也是未引用导出的候选集。三个包都只写 `src/**`，所以测试目录（如根 `tests/`）天然不在扫描里——这也是 `ignoreDependencies` 要单独豁免 `@nestjs/testing`、`supertest` 的原因：它们只在 tests 里用，knip 看不见。
- `entry`：import 图的起点。配置里没写，knip 用默认入口规则：每个 workspace 的 `index` / `cli` / `main`（根目录和 `src/` 下各一套），再叠加框架插件探测到的入口。实际生效的是 `packages/api` 的 `src/main.ts`（Nest）和 `packages/web` 的 `index.html`（Vite），core 走 `src/index.ts` 这类约定。

根 workspace 的 `entry` / `project` 都是空数组，含义是：根目录仍在 knip 的 workspace 名单里（`knip --debug` 能看到 `archai-studio`），但不贡献任何待扫描文件，只承载根 `package.json` 的依赖声明和全局 `ignoreDependencies`。

## 二、什么算"未引用"

knip 不做正则猜测：它从每个 workspace 的入口出发，沿 import / require / re-export 建立可达图，再拿图和 `project` 文件集对比。结果分三层：

1. **文件级**：在 `project` 里、但从任何入口都走不到的文件 → `Unused files`。例如 `packages/core/src/schemas/deepen-check.ts` 就属于这一类。
2. **导出级**：文件本身可达，但某个 `export` 没有被其他文件 import → `Unused exports` / `Unused types`；类成员、枚举成员同理。入口文件自身的导出默认不报（`--include-entry-exports` 关闭），否则每个 `index.ts` 的公共 API 都会红。
3. **依赖级**：`package.json` 声明了但源码没 import → `Unused dependencies`；源码 import 了却不在 `package.json` → `Unlisted dependencies`；路径解析不了 → `Unresolved`；同一导出重复 → `Duplicates`。`ignoreDependencies` 是这一层的白名单，四条例外各对应一种"knip 看不见但确实在用"：只在 tests 用（`@nestjs/testing`、`supertest`、`@types/supertest`）、只由 husky 调用（`lint-staged`）、声明在 api 但被根 tests 借用（`better-sqlite3`）。

`packages/api` 的 `ignoreExportsUsedInFile: true` 是唯一的判定放宽：同一文件内被自己引用的导出不算未引用，给 `schema.ts` 里被同文件 `ALL_TABLES` 消费的表对象用。core / web 保持默认 `false`，即"只有文件内部用、没有任何外部 import"的导出照样算未引用。

默认不报的还有 namespace 再导出（`nsExports` / `nsTypes`）和循环依赖（`cycles`）。CI 判红阈值是 `maxIssues = 0`：任意一条 issue 就 exit 1，`verify` 链停在 knip，后面的 `test` 不再执行。

## 三、为什么 server/client 不在检查范围

三层原因，从硬到软：

1. **不是 workspace**：根 `package.json` 的 `workspaces` 只匹配 `packages/*`，`server/`、`client/` 不在 npm workspaces 里，knip 在 workspace 发现阶段就没有它们。
2. **不在任何 project glob**：即使文件放在根目录下，根 workspace 的 `project` 是空数组，三个子包的 `project` 又都限定在各自 `src/**`，两边都收不到它们。
3. **设计上就不该收**：config 顶部注释写明"只覆盖新架构（packages/*）；遗留的 server/ client/ 等在 P7 退役，不进检查范围"。这是范围声明，不是漏配，所以没有用 `ignore` 通配去"假装排除"。

补充事实：当前树里 `server/`、`client/` 目录已经不存在（`npm run start:legacy` 仍指向 `server/src/main.mjs`，属于退役残留）。这条边界现在连"暂时豁免"都算不上——遗留代码已物理移除，knip 的覆盖范围就是全部在跑的源码。

## 四、怎么跑、怎么消红

```bash
npm run knip                                  # 全量，CI 同款
npx knip --workspace packages/api             # 只查一个包
npx knip --include files                      # 只看未引用文件
npx knip --include exports,types              # 只看未引用导出/类型
npx knip --trace-export LORA_REQUEST_LIMITS   # 追某个导出为什么被/没被用
npx knip --trace-file packages/core/src/stage/status.ts
```

消红只有三种正当做法：真没用就删；确属对外 API，就在导出上加 JSDoc `@public`（knip 支持 `@public` / `@internal` / `@beta` 标签）；确实要长期保留又无法标注时，才进配置的忽略白名单（`ignoreFiles` / `ignoreExports` 等，当前均未启用，新增等于放宽契约，需要评审）。不要用 `--no-exit-code` 或把 knip 从 `verify` 里摘掉来"修绿"。
