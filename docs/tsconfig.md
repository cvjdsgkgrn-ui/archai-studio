# TypeScript 配置说明（tsconfig）

> 核对时间：2026-12-06。本次只读核对并新增本文档，没有改动任何 `tsconfig*.json`。
>
> 依据：`tsconfig.base.json`、`packages/core/tsconfig.json`、`packages/api/tsconfig.json`、`packages/web/tsconfig.json`、三个包的 `package.json`、根 `package.json`、`vitest.config.ts`。

**结论先行**

- 后端两包 `core`、`api` 共用 `tsconfig.base.json`；前端 `web` 不继承 base，是一份完全独立的配置。
- 后端是 `module: NodeNext` + `"type": "module"` 的 ESM，相对导入必须带 `.js`；前端是 `ESNext` + `Bundler` + `noEmit`，只做类型检查，发射交给 Vite。
- 所有 tsconfig 里**都没有 `paths` 别名**。跨包只写包名 `@archai/core`，靠 npm workspaces 的软链 + core 的 `exports` 指到 `dist`。
- project references 只有一条：`api → core`；`web` 不在图里。`npm run typecheck` 只覆盖 `core`、`api`。

## 1. 文件清单与继承关系

| 文件                          | extends                    | 输出                              | composite  | references |
| ----------------------------- | -------------------------- | --------------------------------- | ---------- | ---------- |
| `tsconfig.base.json`          | —                          | 只提供公共 `compilerOptions`      | 否         | 无         |
| `packages/core/tsconfig.json` | `../../tsconfig.base.json` | `src` → `dist`（js + d.ts + map） | 是（继承） | 无         |
| `packages/api/tsconfig.json`  | `../../tsconfig.base.json` | `src` → `dist`（js + d.ts + map） | 是（继承） | `../core`  |
| `packages/web/tsconfig.json`  | 无                         | `noEmit`，只做类型检查            | 否         | 无         |

补充：

- 根目录没有 `tsconfig.json`，只有 base 和三份包配置，所以 `tsc -b` 必须显式写包路径，裸跑 `tsc` 不会找到项目。
- `core`、`api` 的 `include` 都只有 `src/**/*.ts`；`web` 是 `src/**/*.ts`、`src/**/*.tsx`。`tests/`、`scripts/` 不在任何一份 tsconfig 里。
- `core` 把 `module`、`moduleResolution`、`lib` 又写了一遍，值与 base 相同，属于显式重复；`api` 则完全依赖继承。

## 2. module 设置

| 配置               | core             | api                | web                             |
| ------------------ | ---------------- | ------------------ | ------------------------------- |
| `module`           | `NodeNext`       | `NodeNext`（继承） | `ESNext`                        |
| `moduleResolution` | `NodeNext`       | `NodeNext`（继承） | `Bundler`                       |
| `target`           | `ES2023`         | `ES2023`           | `ES2023`                        |
| `lib`              | `ES2023`         | `ES2023`           | `ES2023`、`DOM`、`DOM.Iterable` |
| `types`            | 未设置           | `["node"]`         | `["vite/client"]`               |
| `jsx`              | —                | —                  | `react-jsx`                     |
| `noEmit`           | 未设置（会发射） | 未设置（会发射）   | `true`                          |

### 2.1 后端：NodeNext + ESM

`core`、`api` 的 `package.json` 都是 `"type": "module"`，配合 `module` / `moduleResolution` 的 `NodeNext`，按 Node 的 ESM 规则解析：

- 相对导入必须写扩展名，且写 `.js`（源码是 `.ts`，指到编译后的 `.js`）。实测 `core`、`api` 源码中共 234 处 `from './…'` 相对导入，全部以 `.js` 结尾；`../` 形态也未发现省略扩展名的写法。
- 包导入按目标包的 `exports` 解析，`@archai/core` 会落到 `packages/core/dist/index.js` / `dist/index.d.ts`（详见第 4 节）。
- `api` 设了 `types: ["node"]`，只把 Node 的全局类型收进来；NestJS 的类型通过显式 import 获得，不靠全局注入。`core` 没设 `types`，见 2.3。

### 2.2 前端：ESNext + Bundler + noEmit

`web` 由 Vite 构建，所以配置按“打包器”来：

- `moduleResolution: Bundler` 允许省略扩展名的相对导入（Vite 习惯），不要求像 NodeNext 那样写 `.js`。
- `lib` 额外加 `DOM`、`DOM.Iterable`，`jsx: react-jsx` 走 React 17+ 的自动运行时。
- `noEmit: true`：tsc 只检查类型，不产出文件；真正的产物由 `vite build` 生成，sourcemap 也由 `packages/web/vite.config.ts` 的 `build.sourcemap` 控制，与 tsconfig 无关。
- `types: ["vite/client"]` 提供 `import.meta.env` 和静态资源模块声明，同时把 Node 全局排除在外，避免前端代码误用 `process`、`Buffer`。

### 2.3 types 与 lib 的边界

- `core` 未设置 `types`，TypeScript 会自动把向上查找到的 `node_modules/@types` 全部纳入全局类型。当前根目录下有 `@types/node`、`@types/react`、`@types/supertest` 等，core 的全局类型面因此比它实际需要的大。
- 但 core 源码刻意保持平台中立：没有任何 `node:` 导入，也没有使用 `process`、`Buffer` 等 Node 全局；`packages/core/src/export/zip.ts` 的注释写得很直接——“用 Uint8Array + DataView 而不是 Buffer：core 要能被浏览器端打包，Buffer 是 Node 全局，引进来 Vite 会直接构建失败”。这同时暴露了 `types` 未收窄的风险：在 core 里写 `process.env` 时 tsc 不会报错，等到 web 打包或运行才炸。
- `api` 只要 Node 类型；`web` 只要 `vite/client`。两边都无法直接使用对方的全局类型，类型层面形成了一道边界。

## 3. strict 相关开关

| 开关                               | core / api（来自 base） | web                                  | 说明                                     |
| ---------------------------------- | ----------------------- | ------------------------------------ | ---------------------------------------- |
| `strict`                           | `true`                  | `true`                               | 严格模式总开关                           |
| `noUncheckedIndexedAccess`         | `true`                  | `true`                               | 索引访问结果带 `undefined`               |
| `noImplicitOverride`               | `true`                  | 未设置（默认 `false`）               | 覆盖成员必须写 `override`                |
| `exactOptionalPropertyTypes`       | `false`（显式）         | 未设置（默认 `false`）               | 可选属性允许显式赋 `undefined`           |
| `skipLibCheck`                     | `true`                  | `true`                               | 跳过 `.d.ts` 内部的类型检查              |
| `forceConsistentCasingInFileNames` | `true`（显式）          | 未设置；默认 `true`（TS 6.0.3 实测） | 同一文件不得只用大小写区分               |
| `useDefineForClassFields`          | `false`（显式）         | 未设置；ES2023 下默认 `true`         | 类字段用赋值还是 `Object.defineProperty` |

- `strict: true` 覆盖 `strictNullChecks`、`noImplicitAny`、`strictFunctionTypes`、`strictPropertyInitialization` 等一整组。后端还要处理 DTO 与实体字段的可空性，新增字段时需自己给初始值或明确可选，不能指望编译器补默认值。
- `noUncheckedIndexedAccess` 不属于 `strict` 家族，三个包都额外打开了。`arr[i]`、`record[key]` 的结果是 `T | undefined`，必须判空后再用；这也是大量 `??`、`if (!x) return` 的来源。
- `exactOptionalPropertyTypes` 不属于 `strict`，base 里显式写成 `false`。效果是 `{ a?: string }` 可以接收 `a: undefined`，贴合 JSON 请求体与 PATCH 语义；若改成 `true`，`{ a: undefined }` 会直接报错，需要先清一遍 DTO。
- `noImplicitOverride` 只在后端打开；`web` 没开，重写成员写不写 `override` 都不会报。跨包复制类或类型时要注意这条差异。
- `forceConsistentCasingInFileNames` 虽然只有 base 显式写了，但默认就是 `true`（TS 6.0.3 实测：不加该开关，同一文件用两种大小写导入也会报 TS1149），`web` 未设置时行为与开启一致，不需要额外补。
- `skipLibCheck: true` 三个包都有：不检查 `.d.ts` 内部的类型错误，编译更快、也能绕开第三方声明冲突。代价是自身生成的声明文件里的问题同样可能被跳过，源码本身仍然照常检查。

### 3.1 装饰器与类字段（NestJS 相关）

base 里固定了三项，`core`、`api` 都继承：

```json
"experimentalDecorators": true,
"emitDecoratorMetadata": true,
"useDefineForClassFields": false
```

- `experimentalDecorators` + `emitDecoratorMetadata` 是 NestJS 依赖注入的前提：构造器参数类型要进 `design:paramtypes` 元数据，否则 `Test.createTestingModule` 解析 provider 时会失败。
- `useDefineForClassFields: false` 是相对 `target: ES2023` 默认值（`true`）的显式回退，保持“构造器里赋值”的旧语义，避免类字段先被 `defineProperty` 成 `undefined` 再赋值。它与装饰器、参数属性配合时更接近 Nest 与 Drizzle 实体期望的行为，不要顺手改成 `true`。
- `web` 不继承这三项，`useDefineForClassFields` 走 ES2023 默认的 `true`。前后端的类字段初始化语义并不相同，共用带字段初始化的类时要留意。

## 4. paths 别名：没有

`tsconfig.base.json` 与三份包 tsconfig 都没有 `compilerOptions.paths`，`tsc -p <包> --showConfig` 的输出里也没有这个键。仓库里的跨包引用不是靠 paths，而是靠 workspace 包名：

1. 根 `package.json` 声明 `"workspaces": ["packages/*"]`，npm 在根 `node_modules` 建软链：`node_modules/@archai/core -> ../../packages/core`（`readlink` 实测）。
2. `packages/core/package.json` 的入口全部指向构建产物：

   ```json
   "main": "./dist/index.js",
   "types": "./dist/index.d.ts",
   "exports": {
     ".": {
       "types": "./dist/index.d.ts",
       "default": "./dist/index.js"
     }
   }
   ```

3. `core`/`api` 用 NodeNext、`web` 用 Bundler，都会读这个 `exports`，所以类型和运行时都落在 `dist`，不是源码。全仓 `from '@archai/core'` 共 19 处，分布在 `packages/api/src` 的 16 个文件与 `packages/web/src` 的 3 个文件。

唯一的“源码直连”在测试侧，不在 tsconfig：

```ts
// vitest.config.ts
resolve: {
  alias: {
    '@archai/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
  },
},
```

注释写得很明确：“测试直接吃源码，不要求先 build core”。这个 alias 只影响 Vitest 的运行时解析，不改变 tsc 的类型解析，也不影响 `vite build`。

由此产生的实际约束：

- `core` 没构建或构建过期时，`api` 的 `tsc -b` 会靠 project reference 自动重建 `core`；但 `web` 的 `tsc -p` 和 `vite build` 没有这条链路，只会读到旧的（或缺失的）`dist`。根 `predev` 先 `npm run build -w @archai/core`、根 `build` 按 core → api → web 的顺序，就是为保证这一点。
- 编辑器跳转到 `@archai/core` 会先落到 `dist/index.d.ts`；因为 base 开了 `declarationMap`，还能继续跳回 `core/src`。
- 若以后真要加 `paths`（例如把 `@archai/core` 指到 `../core/src`），必须同步改 `vitest.config.ts` 的 alias 和 `packages/web/vite.config.ts` 的 `resolve.alias`。tsc 的 `paths` 只影响类型解析、不会改写 emit，Node 运行时也不会认，单改 tsconfig 会出现“类型检查过、启动或打包挂”。

## 5. project references 怎么串起来

依赖图只有一条边：

```text
packages/core   （composite，叶子，无 references）
      ↑
packages/api    （composite，references: ../core）

packages/web    （独立，无 references，noEmit）
```

- `composite: true` 由 base 继承给 `core`、`api`。它隐含 `incremental: true`，并要求产出声明文件（`declaration: true` 同样来自 base）。实际增量信息落在 `packages/core/tsconfig.tsbuildinfo`、`packages/api/tsconfig.tsbuildinfo`（`tsc -b --verbose --dry` 实测路径）。
- `api` 的 `references: [{ "path": "../core" }]` 只负责**构建编排**，不负责 import 重定向。`api` 里的 `@archai/core` 仍然按包 `exports` 解析到 `core/dist`；reference 保证在编译 `api` 之前先把 `core` 建到最新。
- `tsc -b packages/api` 会自动把 `core` 拉进本次构建。实测输出：

  ```text
  2:32:58 PM - Projects in this build:
      * packages/core/tsconfig.json
      * packages/api/tsconfig.json
  ```

- 根 `package.json` 的相关脚本：
  - `typecheck`: `tsc -b packages/core packages/api --pretty false`。名字叫 typecheck，实际是 build mode，需要发射时会写 `dist` 与 tsbuildinfo。
  - `build`: 先 `clean`，再依次 `build -w @archai/core`、`@archai/api`、`@archai/web`。
  - `predev`: 先构建 `core`；`prestart`: 先跑完整 `build`。
- 不要用 `tsc -p packages/api` 代替 `tsc -b`：单项目模式不会展开 reference，可能在 `core` 的 `dist` 过期时直接拿旧声明去检查，得到“假通过”。
- `web` 不在 references 图里：它是消费端，没有任何包 import 它；自身 `noEmit`、不产 `.d.ts`，也无法作为被引用目标。它由 Vite 直接消费 `core/dist`，构建顺序靠根脚本保证，而不是靠 tsc。

## 6. 本次实测

以下均为本机真实输出，执行时间 2026-12-06。

### 6.1 后端类型检查

```text
$ npm run typecheck

> archai-studio@1.3.0 typecheck
> tsc -b packages/core packages/api --pretty false

exit=0
```

除脚本头两行外没有诊断输出。

### 6.2 构建顺序

```text
$ npx tsc -b packages/api --verbose --dry

2:32:58 PM - Projects in this build:
    * packages/core/tsconfig.json
    * packages/api/tsconfig.json

2:32:58 PM - Project 'packages/core/tsconfig.json' is up to date because newest input 'packages/core/src/schemas/deepen-adapter.ts' is older than output 'packages/core/tsconfig.tsbuildinfo'

2:32:58 PM - Project '/Users/sisia-mac/数据/_agent_ops/wt/archai/packages/core/tsconfig.json' is up to date

2:32:58 PM - Project 'packages/api/tsconfig.json' is up to date because newest input 'packages/api/src/app.module.ts' is older than output 'packages/api/tsconfig.tsbuildinfo'

2:32:58 PM - Project '/Users/sisia-mac/数据/_agent_ops/wt/archai/packages/api/tsconfig.json' is up to date

exit=0
```

即使只点名 `api`，build mode 也会把 `core` 加进来，顺序是 core → api。

### 6.3 前端独立类型检查

```text
$ npx tsc -p packages/web --noEmit --pretty false

exit=0
```

这条命令不在 `npm run typecheck` / `npm run verify` 里，本次是为核对配置手动执行的；它能通过的前提是 `core/dist` 已经存在（当前存在）。从干净状态应先 `npm run build -w @archai/core`。

## 7. 维护提醒与风险

- **web 没有自动类型检查**：`npm run typecheck` 只跑 `core`、`api`，`verify` 也不含 web；仓库内 `.github/workflows` 只有 `build-installers.yml`，没有类型检查任务。本次手动 `tsc -p packages/web --noEmit` 通过，但后续 web 改坏类型没有自动护栏。下一步可考虑把这条命令并入 `typecheck`（会改脚本，本次未做）。
- **tests 不在任何 tsconfig 的 include 里**：Vitest 用 SWC 只转译不检查类型，`tests/**` 的类型错误不会被 `tsc -b` 发现。若要补，应单独加测试用的 tsconfig，而不是把 `tests` 塞进包的 `rootDir`。
- **core 的全局类型面过宽**：`core` 未设 `types`，会自动收下根目录所有 `@types`（含 `@types/node`），所以 tsc 拦不住 core 里的 `process`、`Buffer` 写法；而 core 的 `dist` 会被 web 打包，`zip.ts` 已经刻意避开 `Buffer` 并注明 Vite 会构建失败。更稳的做法是给 core 设 `types: []`（或按需显式列），把越界留到类型检查阶段发现。
- **web 与 base 的差异是有意还是漂移，需要团队确认**：web 不继承 base，因此没有 `noImplicitOverride`、装饰器、`declaration` 等设置；`esModuleInterop` 也未开（默认 `false`），CJS 互操作交给 Vite。若希望三包共享同一套严格度，应把 web 也改成 `extends`，再只覆盖 `module`、`moduleResolution`、`lib`、`jsx`、`noEmit`、`types`。
- **clean 后不要单独构建 web**：`npm run build -w @archai/web` 只跑 Vite，不会先建 core；从没有 `dist` 的状态会解析不到 `@archai/core`。用根 `npm run build` 或 `npm run dev`（有 `predev`）。
- **两处“看着可以顺手改”的开关不要动**：`exactOptionalPropertyTypes: false` 和 `useDefineForClassFields: false` 都是配合现有 DTO / Nest 装饰器的显式选择，打开或改回默认会带来一批类型与运行时行为变化。
- 本文是 2026-12-06 的快照。改任何 tsconfig 后，应同步更新本文的表格与实测输出，避免文档和配置再次分叉。
