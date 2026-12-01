# ArchAI Studio · 完整前后端架构重构方案

- 状态：**待 YG 审查**（未开工，当前仓库一行未改）
- 日期：2026-12-01
- 目标：把 1.1.2 的「零依赖手写应用」重构成**可交付的完整前后端应用**——类型贯通、界面可改、算法可换、Agent 只能在应用能力边界内行动。
- 交付判据：合并后 `npm start` / 安装包 / 数据迁移 / 252 项既有行为 全部仍然成立。

---

## 0. 你提的八条，逐条落点

| # | 你的要求 | 本方案的落点 | 状态 |
|---|---|---|---|
| 1 | 零第三方依赖是枷锁，要拆掉 | 服务端换 Fastify + Drizzle + Zod；前端换 React + Vite + Tailwind。**依赖清单见 §2，共 21 个直接依赖** | 采纳 |
| 2 | 做成可交付的完整应用，改动方便 | 单仓四包（web/api/core/desktop）+ 三包共享类型；`packages/core` 装全部算法，与 UI/HTTP 解耦 | 采纳 |
| 3 | Agent 是附属能力，只能操控应用内功能 | 工具层收成 `apps/api/src/agent/tools/`，四档能力策略（读 / 算 / 写数据 / 永不），算法模块不对工具开放 | 采纳 |
| 4 | 八个功能用开源工具的最小可用单元改造 | 每个阶段认领一个库的最小用法，见 §5 的对应表；全部可替换、可退回 | 采纳 |
| 5 | Agent 能用算数，不能改算法 | 算法是 `core` 的纯函数，只读；Agent 只能**调用**，工具注册表里没有任何写代码/写算法的口子 | 采纳 |
| 6 | 前端用业界用得最多的那套 | **React 19**（26.0 M 周下载，量化见 §2.2） | 采纳 |
| 7 | 走完再说（导出/安全等） | 本方案已把导出、安全、打包列入 §6、§7，但不展开新功能 | 范围锁定 |

---

## 1. 现状与要保的东西

现状（实测）：`server/src` 58 文件 11,297 行、`client` 22 文件 5,090 行、31 个测试文件 252 项全绿、`bridge` 8 个 py 1,102 行、`desktop/main.mjs` 167 行。

**必须原样保住的行为**（回归清单，重构后逐条验）：

1. 八阶段定义只有一份来源，前端导航与后端 `/meta` 同源。
2. 分区：铺满、不重叠、入口朝街、显式面积清单进预算。
3. 体块：GFA 两种口径（逐层累加 / 首层×层数）、退台不丢、`baseElev` 与 Level 联动。
4. 导出：OBJ 原点西南角、DXF 28 面、IFC 4 板 1 层标高对得上、同输入两次导出字节一致。
5. 安全：Host 校验挡 DNS 重绑定、非 GET 校验 Origin、`resolveInside` 拒 `..`、非安全类型强制下载。
6. 数据：`server/data` 里已有的库能被新版直接打开，不丢一条记录。
7. 离线优先：没有 Key 时全流程可用，生成内容明确标「离线示例」。
8. 桌面版：双击即用、端口固定段、日志落盘、`ARCHAI_SMOKE=1` 自检。

---

## 2. 技术选型（附量化依据）

### 2.1 选型原则

1. **用量最大者优先**（周下载量，2026-12-01 取自 npm registry API，单位：次/周）。
2. **能用最小单元就用最小单元**：一个库只取我真正需要的那一个能力，不为它换掉整个架构。
3. **每层都要能单独换掉**：算法在一层、HTTP 在一层、界面在一层，换库不牵连。

### 2.2 前端（你问的「用得最多的是什么」）

| 层 | 选它 | 周下载 | 理由 |
|---|---|---|---|
| 框架 | **React 19** | **252.5 M**（Vue 25.7 M、Angular 8.2 M、Svelte 9.7 M） | 断层第一，生态、组件、AI 生成代码的覆盖率都最高 |
| 构建 | **Vite** | 270.0 M | 生态默认，HMR 秒级 |
| 样式 | **Tailwind CSS 4** | 172.4 M | 改样式不用来回翻 CSS 文件 |
| 组件原语 | **Radix UI**（按需单项） | `@radix-ui/react-dialog` 91.3 M | 只取无障碍原语，不引整套设计系统，样式我们自己控 |
| 图标 | **lucide-react** | 131.5 M | 树摇、风格统一 |
| 服务端状态 | **TanStack Query** | 84.0 M | 缓存、重试、失效，替掉手写 fetch 状态 |
| 路由 | **React Router 8** | 75.5 M（react-router-dom） | 事实标准 |
| 3D 体块 | **three.js** + `@react-three/fiber` | 38.6 M / 8.8 M | 替换现在的 Canvas 手写等距投影；r3f 是 React 生态里的标准做法 |
| 表单 | **react-hook-form** + Zod | 60.5 M | 与 Zod 共享同一份 schema |
| 提示 | **sonner** | 54.7 M | 一行 API |

> 不选：Next.js（81.9 M）。它是全栈 SSR 框架，而 archai 是**本机单用户、数据在本地**，SSR 没有服务对象，反而把 Electron 打包变复杂。这是唯一一个「用量高但不选」的，理由写在这里备查。

### 2.3 后端

**框架定为 NestJS 11（Fastify adapter）**——2026-12-01 用户拍板方案 B。理由不是流行度，而是：工程约束由框架本身强制（见下表最后一行与 §2.6）。

| 层 | 选它 | 周下载 | 理由 |
|---|---|---|---|
| 框架 | **NestJS 11** `@nestjs/core` | 23.4 M | 模块 / 控制器 / Provider / DI 容器四件套。分层是编译期约束，不是口头约定；循环依赖启动即报错 |
| HTTP 适配 | **`@nestjs/platform-fastify`** | 3.2 M | 保留 Fastify 的吞吐与 JSON Schema 序列化，同时走 Nest 的 DI |
| 数据库 | **better-sqlite3 13** + **Drizzle ORM** | 15.8 M / 45.6 M | 同步 API 与现在 `node:sqlite` 用法同构，迁移代价最小；Drizzle 生成 SQL 且类型贯通。Drizzle 与框架无关，只被 Provider 包一层 |
| 校验 | **Zod 4** + **nestjs-zod** | **432.1 M** / 1.7 M | 一份 schema 同时当 DTO、表单校验、Agent 工具参数、OpenAPI 组件。**不用 class-validator**（16.9 M）：那会让同一份规则写两遍 |
| 文档 | **@nestjs/swagger** | 11.5 M | 从 DTO 生成 OpenAPI，比 `@fastify/swagger`（4.7 M）更成熟；前端用 `openapi-typescript`（17.7 M）生成类型 |
| 日志 | **pino**（Nest 内建 Logger 可接） | 76.1 M | 结构化，桌面版直接落文件 |
| 测试 | **Vitest 5** + **@nestjs/testing** + **Playwright** | 178.0 M / 14.7 M / 168.0 M | 单元测核心函数；`@nestjs/testing` 整模块替换做 API 集成；Playwright 替掉 `tools/ui-walk.mjs` |
| 语言 | **TypeScript 7** + **tsx** | 416.6 M / 4.2 M | 需开 `emitDecoratorMetadata` + `experimentalDecorators`（Nest 的硬要求，写进 `tsconfig.base.json`） |

### 2.4 Agent

| 层 | 选它 | 周下载 | 理由 |
|---|---|---|---|
| 模型接入 | **Vercel AI SDK 7** + `@ai-sdk/openai` | 42.5 M / 23.1 M | 原生支持 tool calling，替掉现在「让模型吐一行 JSON 再正则解析」（`parseToolCall`）这套易碎做法 |

### 2.5 明确**不**引入（每条都有理由，不是漏了）

| 不引 | 为什么 |
|---|---|
| Prisma（23.7 M） | 要生成 client、要引擎二进制，Electron 打包会多一个平台相关产物；Drizzle 是纯 TS |
| Biome（71 k） | 用量太低，ESLint + Prettier 更稳 |
| `dxf-writer`（45 k） | 用量太低且能力弱于我现有的手写 DXF 250 行；改为**保持自研但抽成可替换接口**（见 §5.7） |
| next-auth / 完整账号体系 | 账号服务本身还没部署，先留接口不实现 |
| Redux / MobX | TanStack Query + 局部 state 够用，状态管理的复杂度不该先付 |

### 2.6 严格工程化的六道护栏（框架不送的，必须自己装）

框架只决定「结构写在哪」，不决定「结构能不能被破坏」。下面六条是**方案能否成立的前提**，全部进 CI：

| 要防的问题 | 工具 | 周下载 | 配置要点 |
|---|---|---|---|
| 层与层互相乱 import | **eslint-plugin-boundaries**（备选 `dependency-cruiser`） | 3.2 M（备选 9.5 M） | 硬规则：`core` **禁止** import `api` / `web` / 任何框架包；`api` 禁止 import `web`；`web` 只许从生成的客户端进 |
| 写了没人用的死代码 | **knip** | 30.7 M | CI 跑；新增未引用导出直接红 |
| `any` 悄悄蔓延 | **type-coverage** | — | 阈值 99%，低于失败 |
| 测试覆盖率回退 | **@vitest/coverage-v8** | 63.4 M | `core` 90% / `api` 70% / `web` 不设阈值（e2e 管） |
| 提交前没跑检查 | **husky + lint-staged** | 48.0 M | pre-commit 只跑改动文件的 typecheck + 相关测试，全量留 CI |
| API 契约与实现对不上 | **@nestjs/swagger → openapi-typescript** | 11.5 M → 17.7 M | 生成 `web/src/lib/api-types.ts`；后端改字段，前端编译期报错 |

**Nest 额外白送的、但要注意的三条**：

1. **循环依赖会在启动时炸**——这是优点（现在 `services/` 有跨域引用，重构后会被迫理清），代价是 P4 期间会遇到一批 `Circular dependency`，要拆成 Provider 或前向引用。
2. **Provider 注册即能力**——Agent 工具不写进模块的 `providers` 数组就**不存在**，这正好把「Agent 被限制在应用内功能」变成结构事实。
3. **装饰器要开 `emitDecoratorMetadata`**——写进 `tsconfig.base.json`，且 `tsx`/vitest 都要用 `@swc/core` 或 `unplugin-swc` 才能正确发射元数据（不配这一步，DI 会静默拿到 `undefined`）。

---

## 3. 目标架构：单仓四包 + 三包共享

```
archai-studio/
├── package.json                 # npm workspaces 入口，脚本只有 4 个
├── tsconfig.base.json
├── packages/
│   ├── core/                    # ★ 纯 TS 算法层：无 HTTP、无 React、无 IO
│   │   ├── src/stages.ts            # 八阶段唯一定义
│   │   ├── src/geometry/            # 体块 / 剖面 / 轴测 / 表皮（纯函数）
│   │   ├── src/zoning/              # 分区：解析 → 预算 → 二分切分
│   │   ├── src/plan/                # 概念平面四步管线
│   │   ├── src/export/              # OBJ / DXF / IFC / zip（可替换接口）
│   │   ├── src/metrics/             # 面积、GFA、FAR、面积预算
│   │   ├── src/style/               # 六维打分
│   │   └── src/schemas/             # ★ 全部 Zod schema + 推导类型（唯一真源）
│   ├── api/                     # ★ NestJS 11 + Fastify adapter + Drizzle
│   │   ├── src/main.ts              # bootstrap：FastifyAdapter + 全局过滤器 + Swagger
│   │   ├── src/app.module.ts        # 根模块，只做组装
│   │   ├── modules/
│   │   │   ├── projects/            # controller + service + repository（一域一模块）
│   │   │   ├── design/              # zoning / massing / style / section
│   │   │   ├── cases/               # 抓取、图片、分类、辩论
│   │   │   ├── export/              # OBJ / DXF / IFC / zip / 成果包
│   │   │   ├── system/              # settings / backup / update / attachments
│   │   │   └── agent/               # 见下
│   │   ├── db/
│   │   │   ├── schema.ts            # Drizzle 表定义（对齐现有 v2 库）
│   │   │   ├── migrate.ts           # 启动时迁移，兼容已有库
│   │   │   └── db.provider.ts       # 单例 Provider，注入到各 service
│   │   ├── common/                  # 守卫（Host/Origin）、过滤器、拦截器、pipes
│   │   └── modules/agent/
│   │       ├── tools/               # 一工具一文件，@Injectable() + 声明能力档位
│   │       ├── tool.registry.ts     # 白名单注册表（providers 数组决定存在与否）
│   │       ├── policy.ts            # 四档能力策略 + 拒绝对白名单
│   │       └── loop.ts              # AI SDK 的 tool calling 循环
│   └── web/                     # ★ React + Vite
│       ├── src/app.tsx              # 路由壳
│       ├── src/views/               # 八阶段，一屏一文件（沿用现在的分法）
│       ├── src/components/          # 通用件（表格、表单、抽屉、3D 视图）
│       ├── src/lib/api.ts           # openapi-typescript 生成的客户端
│       └── src/lib/queries.ts       # TanStack Query hooks
├── apps/
│   └── desktop/                 # Electron 壳（保留现在 167 行的全部行为）
├── bridge/                      # Python 桥（不动，只改对外的 JSON 契约位置）
├── tests/
│   ├── unit/                    # Vitest，跑 packages/core
│   ├── api/                     # Vitest + Fastify inject，跑真实库
│   └── e2e/                     # Playwright，走完八阶段
└── data/                        # 运行时数据（gitignore）
```

**为什么这么切**（一句话一条）：

- `core` 无 IO 无框架 → 算法可单测、可替换、可被 Agent 调用而不被 Agent 修改。
- `schemas` 是唯一真源 → 请求校验、表单校验、工具参数、BFF 类型、API 文档五处共用，不会漂移。
- `api/services` 只做持久化与编排，**不实现算法** → 想换算法只动 `core` 一处。
- `web` 只认生成的 API 客户端 → 后端改字段，前端编译期就报错。

---

## 4. 分阶段实施（每阶段独立可验收）

> 顺序原则：**先立骨架、再搬算法、最后换界面**。算法先动会让两层同时不可用，出问题分不清是谁的。

### P0 · 骨架（0.5 天）

- 建四包 workspace、`tsconfig.base.json`（含 `emitDecoratorMetadata` / `experimentalDecorators` / `strict` / `noUncheckedIndexedAccess`）、ESLint + Prettier、Vitest + Playwright 配置。
- **六道护栏当场装上**（§2.6）：`eslint-plugin-boundaries` / `knip` / `type-coverage` / `@vitest/coverage-v8` / `husky + lint-staged` / Swagger→types 生成脚本。**先装护栏再写代码**，否则等代码写完再补规则会被迫大面积重构。
- `tsx` 与 vitest 都配 `unplugin-swc`，保证装饰器元数据正确发射（不配则 DI 静默拿到 `undefined`）。
- 根 `package.json` 脚本收敛为：`dev`（并行起 web+api）、`build`、`test`、`start`（起构建后的 API + 静态 web）、`lint:arch`（boundaries）。
- 建分支 `refactor/app-architecture`，**不动 main**。

验收：空壳 NestJS 能起、空壳 web 能开、`npm test` 跑通 1 个样例测试、`lint:arch` 与 `knip` 零输出。

### P1 · 类型与 schema 下沉（1 天）

- 把现有 `stages.mjs`、各 service 里散布的字段约定，收成 `packages/core/src/schemas/` 的 Zod schema。
- 现有 252 项测试里的断言口径逐条对照，确保 schema 不松也不紧。

验收：`schemas` 单测通过；用 3 个真实项目 JSON 做 round-trip，字段零丢失。

### P2 · 算法搬迁（2 天）

- `zoning / massing / section / facade / plan-* / area-budget / export / style` 逐文件迁到 `packages/core`，**逻辑一行不改**，只加类型与 export。
- 每个文件迁完立刻把对应的旧测试改写成 Vitest 版跑绿，不允许攒到最后。

验收：252 项全部在 Vitest 下绿；对一个真实项目，新旧两版导出的 OBJ/DXF/IFC **字节完全一致**（这是最关键的一条验收，用法见 §8）。

### P3 · 数据层（1 天）

- Drizzle 表定义对齐现有 v2 结构（9 张旧表 + `massings/styles/chain_entries`）。
- 迁移脚本：读 `PRAGMA user_version`，已是 2 就只做「补列」；旧的 thought_chains 拆分逻辑保留。
- 启动前 `wal_checkpoint` + 备份到 `data/backups/`（沿用现有做法）。

验收：拿一份真实 `server/data/archai.sqlite` 副本，新版能打开、记录数一致、`user_version` 正确、老版本仍能打开（向后兼容）。

### P4 · API 重写（2.5 天，NestJS）

- 45 组端点按域切成 6 个模块：`projects / design / cases / export / system / agent`。每个模块 = 1 controller（薄）+ 1 service（编排）+ 1 repository（SQL）。
- 安全先行：`common/guards/localhost.guard.ts` 把现有 `rejectReason()` 逻辑搬成全局 Guard（Host/Origin）；`common/interceptors/download.interceptor.ts` 接管 `sendFile` 的下载策略。
- DTO 用 **nestjs-zod**：一个 `createZodDto(schema)` 同时拿到校验、类型、OpenAPI 组件。`ZodValidationPipe` 全局注册。
- `@nestjs/swagger` 出 OpenAPI，`openapi-typescript` 生成 `web/src/lib/api-types.ts`。
- **预期会遇到**：原 `services/` 里跨域互相调用的地方（zoning ↔ massing ↔ export）会被 DI 的循环依赖检测拦下，拆成「下层 Provider + 上层编排」两层来解决——这是 P4 多出来的那半天。

验收：现有 `test/api.test.mjs` 的 30+ 条 HTTP 断言搬成 `@nestjs/testing` + `supertest` 版本跑绿；`/docs` 能打开；`eslint-plugin-boundaries` 零违规。

### P5 · Agent 重做（1 天）

- 换 AI SDK 的 tool calling：工具用 Zod 声明参数，模型直接给结构化调用，**删掉 `parseToolCall` 与「只输出一行 JSON」的约定**。
- 工具清单仍是 11 个 + 新增 `compute_*` 只读算数工具（§5.8），**每个工具一个 `@Injectable()` 类**，注册进 `agent.module.ts` 的 `providers` 数组——不注册就不存在，这是结构性保证。
- `policy.ts` 落四档能力（§5.9）；`ToolRegistry` 启动时自检：`forbidden` 档工具数为 0，否则拒绝启动。

验收：离线模式下 11 个工具全部可被单独调用并返回确定性结果；在线模式下「排一下分区并报数字」端到端走通，轨迹可回放。

### P6 · 前端重写（3 天，可与 P5 并行）

- 八阶段一屏一文件，`views/` 结构沿用（`brief/cases/debate/zoning/massing/style/chain/assets`）+ `agent` + `settings` + `projects`。
- TanStack Query 接管所有读写；表单用 react-hook-form + 同一份 Zod schema。
- 3D 换 three.js / r3f；分区图仍出 SVG（`core/export` 生成，前端只渲染）。
- Tailwind 承载现有设计语言（纸色底 `#f7f4ec`、宋体标题、细线框），不换视觉，只换实现。

验收：Playwright 走完八阶段 + Agent + 设置页，控制台零错误、零 404、移动端 390 宽无溢出。

### P7 · 打包与迁移收口（1 天）

- Electron 改为加载构建产物（`apps/api/dist` + `packages/web/dist`），`main.mjs` 的端口段、日志、smoke 全部保留。
- electron-builder 配置搬到 `apps/desktop`，`extraResources` 指新路径；CI 两个 job 更新。
- 老用户升级：旧 `data/` 目录自动接管，首次启动打印一行迁移日志。

验收：macOS arm64 出包、Windows x64 出包；装完 `ARCHAI_SMOKE=1` 通过；用旧数据启动能看到原有项目。

**合计 12 个工作日**（NestJS 版；纯 Fastify 版是 11.5）


### P0 完成记录（2026-12-01，已实测）

分支 `refactor/app-architecture`，**legacy 仍可运行**（`npm start` / `npm run dev` 未改指向）。

| 验收项 | 证据 |
|---|---|
| 四包骨架 | `packages/core`（纯算法，无 IO）、`packages/api`（NestJS 11 + Fastify adapter）、`packages/web`（React 19 + Vite 8 + Tailwind 4） |
| 空壳 NestJS 起得来 | `GET /api/v1/health` → `{"ok":true,"version":"2.0.0-dev","stages":8}` |
| Swagger | `GET /docs` → 200 |
| `npm run test:new` | Vitest 4 项全绿（core 2 + api 集成 2） |
| `npm run test:legacy` | **252 项全绿未动** |
| `lint:arch` | 0 违规；**故意写违规文件验证过**：core 里 import `@nestjs/common` → `no-restricted-imports` 报错 |
| `knip` | 零输出 |
| `npm run build` | core/api/web 三包全部产出；web 产物 253.76 kB / gzip 78.83 kB |

**P0 期间踩到并已解决的四个坑**（写在这里，P1 之后不要再踩）：

1. **TypeScript 版本被 typescript-eslint 卡住**：`typescript-eslint@8` 的 peer 是 `>=4.8.4 <6.1.0`，npm 上的 latest 是 7.0.2，直接装会 ERESOLVE。**用 TS 6.0.3**。
2. **nestjs-zod@5.6 只支持 Nest 10/11**，Nest 12 会 ERESOLVE。**整个 Nest 栈锁 11.2.12**，swagger 11.4.8。
3. **`tsx` 跑不了带 Swagger 装饰器的 Nest 入口**：esbuild 不发射装饰器元数据，`@nestjs/swagger` 在 `__decorateElement` 处炸 `Cannot read properties of undefined (reading 'value')`。**dev 与 test 都必须走 `unplugin-swc` 或先 `tsc -b`**；当前 `api:dev` 用 `tsx watch` 仍会踩到，P4 加 DTO 装饰器前必须换成 swc loader。
4. **`FastifyAdapter` + Swagger UI 需要 `@fastify/static`**，否则启动报 `PackageLoader: '@fastify/static' package is missing`。

**P0 未做（刻意推迟）**：`apps/desktop`、Playwright、husky 钩子（目录建了才装）、`@vitest/coverage-v8` 阈值（core 还没有足够代码）。

### P1 进行中记录（2026-12-01）

已把散落在各 service 的字段约定收成 `packages/core/src/schemas/` 的 Zod schema：

| 文件 | 收进来的东西 | 对应的旧文件 |
|---|---|---|
| `enums.ts` | 分区 5 类 / 思维链 8 种 / 素材 5 种 / 风格 6 维 / 辩论 4 维 / 分类 2×4 / 图组 6 类 / 构件 4 类 / 证据 5 档 | zoning / chain / assets / style / debate / classifier / images / components / skill |
| `common.ts` | 坐标、面积、米制、时间戳、JSON 列解析、round/clamp | util.mjs |
| `project.ts` | 项目 CRUD 入参、site_data、阶段完成口径 | projects.mjs |
| `zoning.ts` | 分区矩形、面积派生、夹紧区间、生成入参 | zoning.mjs |
| `massing.ts` | 体块、标高、指标、构件类型 | massing.mjs / levels / levelstore / components |
| `case.ts` | 案例、分类结果、图片、辩论 | cases / classifier / images / debate |
| `style.ts` | 六维打分与证据四档 basis | style.mjs |
| `records.ts` | 思维链、素材、备忘录、附件 | chain / assets / memoranda / attachments |
| `agent.ts` | 工具规格、能力四档、执行轨迹 | agent.mjs |

**P1 测试**：新增 21 项 schema 断言（`tests/unit/schemas.test.ts`），每条都对着旧代码的一条真实规则写——名称 80 字上限、分区坐标 0–100、层数 0–30、层高 2.2–8、占地 ≥2 m、标高 ±60、体块数组不能空、素材类型不静默改写、备忘 4000 字上限、round/clamp/parseJsonColumn 语义、阶段完成口径。整套 25 项绿，legacy 252 项未动。

**P1 已暴露的两个口径冲突**（需要在 P2 搬迁时决定）：

1. **`ZoneSchema` 拒绝越界坐标，旧 `normalizeZones` 是 clamp**。两者不是替代关系：schema 管「写进来的入参」，clamp 管「读库时的历史脏数据」。P2 搬迁时要把 `normalizeZones` 保留为读侧容错，不能拿 schema 顶掉它，否则老库直接 500。
2. **`total_floor_area` 这类派生列在 schema 里是必填，但旧库里可能为 NULL**。P2 读侧要先 `?? 0` 再交给 schema，或者把 schema 的派生字段改成 optional。

### P2 进展（2026-12-01，第 3 轮）

**已搬迁并逐字段对照通过的文件**：

| 旧文件 | 新位置 | 对照结果 |
|---|---|---|
| `server/src/util.mjs` 的 sliceRect / clamp / round / cnNumber | `packages/core/src/geometry/slice.ts` + `schemas/common.ts` | 一致 |
| `server/src/services/massing/services-ground.mjs` | `packages/core/src/metrics/services-ground.ts` | 一致 |
| `server/src/area-budget.mjs` | `packages/core/src/metrics/area-budget.ts` | **逐字段一致（5 组输入）** |

**验收方式**：`tests/unit/area-budget-parity.test.ts` 直接 import 旧实现，与新实现跑同一份输入，深比较全部字段。18 项全绿。这比「看起来一样」硬——旧实现还在仓库里，两边同时跑。

**搬迁时踩到、且必须记住的三件事**：

1. **clamp 的 NaN 语义不能动**。旧 `clamp` 遇到非有限值退回 min，我第一次写成 `Math.min/max` 直接包，NaN 会一路传下去。core 的 clamp 已改成与旧实现逐字节同语义，注释写明别再「顺手优化」。
2. **旧实现的对象形状是「不规范但稳定」的**。`buildAreaBudget` 的三条地下分支里，有两条只返回 `{garageGfa, equipmentGfa, totalGfa}` 三个字段，不是完整对象；`p*` 分区不给 `color`（由 `normalizeZones` 补）。搬迁时必须照抄这个形状，补齐反而让字节级 diff 过不去。
3. **展示默认值属于归一化层，不属于算法层**。`weight / note / color` 由 `normalizeZones` 补，算法只产几何与语义——这条边界定下来后，算法输出才能和旧实现逐字段相同。

### P2 进展（第 4 轮，2026-12-02）

**体块域整组搬迁完成，全部通过对照**：

| 旧文件 | 新位置 | 对照 |
|---|---|---|
| `massing/levels.mjs` | `core/geometry/levels.ts` | 逐字段一致 |
| `massing/levelstore.mjs` | `core/geometry/levelstore.ts` | 逐字段一致（含 setLevelElevation 联动） |
| `massing/components.mjs` | `core/geometry/components.ts` | 逐字段一致 |
| `massing/properties.mjs` | `core/geometry/properties.ts` | 逐字段一致（含 psets） |
| `design/hints.mjs` | `core/metrics/hints.ts` | 逐字段一致（4 种场地） |
| **`massing/massing.mjs`（748 行）** | `core/geometry/massing.ts` | **OBJ / 轴测字节完全相同** |

`tests/unit/massing-parity.test.ts` 12 项全绿。「OBJ 逐层 / 包络 / 轴测：字节完全相同」是 P2 最重要的闸门——同时锁死几何、坐标约定（原点西南角、+x 东、+z 北、+y 上）、面序、注释文本、SVG 排序键。

**防假绿断言**：`objNew(...) !== objNew(..., siteWithVertical, ...)` 且 `length > 500`。没这条，两个都返回 `undefined` 也能「相等」。

**四个真实类型冲突**：① `siteOfMassing` 在 core 里想查库 → 改成调用方传入；② `readonly` 数组 → 显式 `as unknown as`，不改签名；③ `instance.floors` 可能 null → `?? 0`；④ `COMPONENT_TYPE_KEYS` 两处重名 → enums 改名 `COMPONENT_KIND_KEYS`。

**当前**：新测试 55 项绿、legacy 252 项未动、lint/knip/typecheck 全过。

### P2 进展（第 5 轮，2026-12-02）

**分区域搬迁完成**（P2 最大的一块）：

| 旧文件 | 新位置 | 对照 |
|---|---|---|
| `design/constraints.mjs` | `core/metrics/constraints.ts` | 随 zoning 一起验证 |
| **`design/zoning.mjs`（900 行）** | `core/geometry/zoning.ts` | **parseSite / planZones 逐字段；buildSvg 字节完全相同** |

`tests/unit/zoning-parity.test.ts` 21 项全绿，覆盖 6 组输入（显式面积清单 / 总建面+退线 / 高铁差+水体 / 只有关键词 / 空输入 / 只有面积没尺寸）。

**搬迁中发现的三个「旧形状必须照抄」的点**：

1. **`edge` 字段漏进了 zone**。旧 `add()` 写的是 `...zone.rect`，而 `bandRect()` 返回的对象带一个 `edge: 'south'`。这是内部字段，但照抄形状才能逐字段一致。第一次搬迁我按语义只取 x/y/w/h，diff 立刻红了。
2. **全角空格是 SVG 文案的一部分**。`红线范围 … m　用地 …` 中间那个 U+3000 是旧实现的字节，删掉就让 buildSvg 的字节比较失败。ESLint 的 `no-irregular-whitespace` 会拦，改成 `\u3000` 转义后两边都满足。
3. **`parseVertical` / `verticalSentence` 旧实现没导出**。这两条只能对行为断言（高差抽得出、层数抽得出、null 返回空串），测试注释里写清了原因，避免以后有人以为是漏测。

**当前**：新测试 76 项绿、legacy 252 项未动、lint/knip/typecheck 全过。

### P2 进展（第 6 轮，2026-12-02）

**导出层三件搬迁完成**：

| 旧文件 | 新位置 | 对照 |
|---|---|---|
| `export/dxf.mjs`（122 行） | `core/export/dxf.ts` | **DXF 文本字节完全相同** |
| `export/ifc.mjs`（197 行） | `core/export/ifc.ts` | **IFC STEP 字节完全相同（含中文 \X2\ 转义）** |
| `export/package.mjs` 的 `buildZip` | `core/export/zip.ts` | **zip 字节完全相同** |

`tests/unit/export-parity.test.ts` 9 项全绿。测试用了带退台（insets 逐层不同）+ 地下（baseElev −3.2）+ 中文标签的体块，这三种情况同时覆盖最容易出偏差的路径。

**`collectPackage` 没有搬**：它做的是「查库 → 挑最新一条 → 拼文件清单」，属于编排，不属于纯算法。P4 会把它放进 api 的 service；`core` 只留 `buildZip`（纯字节组装）。

**两个真实的技术决定**：

1. **zip 从 `Buffer` 换成 `Uint8Array + DataView`**。Buffer 是 Node 全局，core 一旦引它，Vite 构建浏览器包时会直接失败。字节完全一致（测试用 `Buffer.from(newBuf).equals(oldBuf)` 验证）。
2. **UTF-8 编码手写而不是 `TextEncoder`**。core 的 tsconfig 只有 `lib: ES2023`，`TextEncoder` 的类型在 `lib.dom` 里；引 DOM 类型会让 core 依赖浏览器环境，而它要同时跑在 Node 与 Vite 两边。手写 20 行，零类型依赖。

**当前**：新测试 85 项绿（连跑两次稳定）、legacy 252 项未动、lint/knip/typecheck 全过。

> 一次瞬时失败记录：某次 `vitest run` 报 `1 failed | 6 passed` 文件级失败但用例数仍是 76 passed，紧接着两次连跑全绿。判断是 worker 进程崩溃（api 测试会拉起 NestJS），不是用例问题。若后续复现需查 `--pool` 配置。

### P2 进展（第 7 轮，2026-12-02）

**剖面 + 表皮搬迁完成**：

| 旧文件 | 新位置 | 对照 |
|---|---|---|
| `massing/section.mjs`（341 行） | `core/geometry/section.ts` | **SVG 字节完全相同**（2 方向 × 2 场地 × 空体块） |
| `massing/facade.mjs`（237 行） | `core/geometry/facade.ts` | **OBJ 字节完全相同**（3 种风格） |

**发现一个旧实现的真 bug（照抄未修，已标注）**：

`section.mjs` 里写的是 `levelKind: floor.levelKind`，但 `levelsOf()` 返回的字段叫 `level`。**所以剖面的 `levelKind` 永远是 `undefined`**。搬迁时照抄并在代码里写明：修它要单独一次变更 + 回归，否则「搬迁」和「改行为」混在一起，出问题分不清是谁引起的。

### 修掉一个测试基础设施的真问题

第 6 轮记的「偶发 1 failed」查清了根因，不是随机崩溃：

```
数据库打不开：server/data/archai.sqlite
  database is locked
❯ openDatabase server/src/db.mjs:40  → process.exit(1)
```

**根因**：parity 测试要 import legacy 实现，而 `server/src/massing/massing.mjs` 在**模块加载时**就 `import db.mjs` 开库。多个 vitest worker 并行时抢同一个 `server/data/archai.sqlite`，撞上 locked 就 `process.exit(1)`，整个测试文件直接失败。

**两层伤害**：① 测试随机不可信；② **测试在写用户的真实数据库**。

**修复**：`tests/setup.ts` 给每个 worker 建独立临时目录，改用 `ARCHAI_DATA_DIR` 指向它。这是保护用户数据，不是「让测试变绿」的补丁。

验证：连跑 6 次全部 99 项绿。用户库事后完整性检查 `integrity_check: ok`、`user_version: 2`、3 projects / 8 cases / 2 zonings / 17 chain_entries 完好。

### P2 进展（第 8 轮，2026-12-02）

**风格打分 + 概念平面头两个文件搬迁完成**：

| 旧文件 | 新位置 | 对照 |
|---|---|---|
| `design/style.mjs`（216 行） | `core/metrics/style.ts` | scoreStyle 逐字段（5 组输入） |
| `plan/plan-site.mjs`（139 行） | `core/plan/site.ts` | deriveSite / placeOutdoor 逐字段（4 朝向 × 5 口径） |
| `plan/plan-program.mjs`（157 行） | `core/plan/program.ts` | 关系表逐项 + 13×13 flowClassOf 全组合 |

`tests/unit/style-parity.test.ts` 11 项、`tests/unit/plan-site-program-parity.test.ts` 9 项，全绿。

**风格层的搬迁边界**：`scoreWithAI` 依赖 `generate()`（模型调用）与 `getSettings()`（读配置），两者都是 IO。core 只保留 **`styleFromAi(payload, corpus, enabledLabels)`** —— 输入是「模型已经返回的结构化 JSON」，输出是维度分数。调用模型与读设置交给 api 层的 service。这条切线让「AI 给的证据必须在原文里找得到」变成可单测的纯函数。

**关系表搬迁的风险点**：`THEATER_RELATIONS` 是 25 条带建筑语义的权重（卸货—舞台 = 10 是因为「布景运输是剧场运营真瓶颈」）。这不是代码，是**设计知识**。所以测试里专门断言了整张表逐项一致，而不是只测函数——

```ts
expect(normalize(relNew)).toEqual(normalize(relOld));
```

权重被悄悄改一位，主轴就会变，整套平面的拓扑跟着变，而单元测试全绿。

**当前**：新测试 **119 项**绿，legacy 252 项未动，lint/knip/typecheck 全过。

### P2 进展（第 9 轮，2026-12-02）

**概念平面 7 个文件搬迁完成**，只剩 `flows / render / concept` 三个：

| 旧文件 | 新位置 | 对照 |
|---|---|---|
| `plan-attach.mjs`（82） | `plan/attach.ts` | splitAttached / attachToHosts / applyAttached 逐字段 |
| `plan-flowpath.mjs`（85） | `plan/flowpath.ts` | 控制点逐字段 + 贝塞尔路径字节一致 |
| `plan-snap.mjs`（129） | `plan/snap.ts` | snapToAxes 三种容差 × 四种形状 |
| `plan-adjacency.mjs`（136） | `plan/adjacency.ts` | sharedEdgeLength + checkAdjacency + 推近修正 |
| `plan-power.mjs`（158） | `plan/power.ts` | powerCells 逐字段 + fitAreas 收敛结果一致 |
| `plan-skeleton.mjs`（250） | `plan/skeleton.ts` | findSpine（含 mustPass）+ buildSkeleton 逐字段 |
| `plan-blocks.mjs`（285） | `plan/blocks.ts` | layoutBlocks 逐字段 + checkBlocks 健康检查 |

**测试里纠正了我自己的三个错误假设**（都是我先写错断言，代码其实是对的）：

1. **附着型阈值算错了**。阈值 = 总功能面积 × 1.2%。1454㎡ 场景下阈值只有 17.4㎡，售票 24㎡ **反而超过阈值不算附着型**。改用 4000㎡ 场景（阈值 48㎡）才对。
2. **斜边用例写错了**。那个三角形有一条**垂直边**，必然被吸附；我以为三条都是斜边。
3. **吸附是「原地改顶点」的**，不是「先算后写」。所以先吸的边会动到后一条边的端点，容差 30° 时实测是 2 吸 1 留，不是 3 全吸。

**发现一个接口陷阱（照抄未改）**：

`fitAreas(seeds, box, target, { rounds: 0 })` 里的 `Number(opts.rounds) || 220` —— **传 0 会变成 220 轮**。调用方以为传 0 能跳过迭代。这是旧实现的接口缺陷，但改它属于行为变更，不在搬迁范围内。测试里把这个实际行为钉住，避免以后有人「顺手修好」。

**当前**：新测试 **145 项**绿，legacy 252 项未动，lint/knip/typecheck 全过。

### 🎯 P2 完成（第 10 轮，2026-12-02）

**概念平面最后三个文件搬完，P2 全部收口。**

| 旧文件 | 新位置 | 对照 |
|---|---|---|
| `plan-flows.mjs`（217） | `plan/flows.ts` | 四类人群/入口规则/隔离矩阵逐项；countCrossings 4 种情形 |
| `plan-render.mjs`（202） | `plan/render.ts` | **SVG 字节完全相同** |
| `plan-concept.mjs`（327） | `plan/concept.ts` | **管线 SVG 字节 + report 逐字段（4 组输入）** |

### P2 汇总

| 指标 | 数值 |
|---|---|
| 搬迁文件 | **29 个**（server/src 全部纯算法模块） |
| 新增 core 代码 | 40 文件 / 8,454 行（legacy 对照：58 文件 / 11,297 行） |
| 新增测试 | **160 项**（16 个文件） |
| legacy 测试 | 252 项，**一行未改、全程绿** |
| 字节级对照覆盖 | OBJ（逐层/包络）· DXF · IFC · zip · 轴测 SVG · 分区 SVG · 剖面 SVG · 表皮 OBJ · 概念平面 SVG |

**为什么 core 只有 8,454 行而 server/src 有 11,297**：差额是 HTTP、DB、AI 调用、文件读写——那些属于 api 层，本来就不该在 core 里。纯算法行的绝对值其实基本持平。

### 本轮修的两个类型问题（都是「强转会抹掉字段」的坑）

1. **`...(c as Record<string, unknown>)` 会把 poly / centroid 在类型上抹掉**。下游 `checkAdjacency` / `renderPlan` 于是全部报「缺少属性」。改成显式声明 `ConceptCell` 形状，而不是用 Record 强转。
2. **`ConceptCell extends PowerCell` 要求 `seed`**。吸附后的多边形已经没有「种子」的概念了，要求 seed 只会逼调用方造假数据。改成不继承。

**当前状态**：新测试 160 项绿、legacy 252 项未动、lint/knip/typecheck/build 全过。

### 🎯 P3 数据层完成（第 11 轮，2026-12-02）

**node:sqlite → better-sqlite3 + Drizzle**，迁移逻辑与 legacy 逐条对应。

| 新文件 | 作用 |
|---|---|
| `packages/api/src/db/schema.ts` | 12 张表定义，与 v2 库**逐列对齐** |
| `packages/api/src/db/open.ts` | 开库 + 版本闸门 + v1→v2 迁移 + 备份 |
| `tests/api/db-migration.test.ts` | 8 项断言 |

**五条验收断言，每条都对应一个真实事故类型**：

1. **建出全部 12 张表 + user_version = 2**
2. **Drizzle 定义的每一列在真实库里都存在** —— 搬迁最常见的错是列名打错（`site_area` vs `siteArea`），这条直接抓
3. **库里的列比 Drizzle 多也算过，但必须报出来** —— 遗留列不能漏看
4. **真实库副本打开后记录数一条不差**，且已是 v2 的库不被判定为「需要迁移」
5. **Drizzle 能真查出数据**（不是只建表不读）

**v1→v2 迁移三条**：

- 先 `wal_checkpoint(TRUNCATE)` 再备份（只备份主文件会漏 WAL 里的数据，这是真实踩过的坑）
- `thought_chains` 的 JSON 数组搬进 `chain_entries`，kind 映射 `task→brief / zoning→zoning / style→style`
- 重复打开不重复搬迁（幂等）

**版本闸门**：库版本 99 时抛 `SchemaTooNewError`，**一个字节都不写**（不建 backups、不建表）。发行版降级重装会写坏数据，这条是防线。

### 修掉的四个自身问题

1. **重复的 re-export 块** —— 我连写了两遍同样的 export，TS 报 `Duplicate identifier` × 13。
2. **`t[Symbol.for('drizzle:Name')]` 索引报错** —— 用 `getTableName()` 才是官方接口。
3. **`entries` 初值无用** —— try/catch 两条分支都会赋值，初值是死代码。
4. **`writeMigrationReport` 是投机代码** —— 没有任何调用方。删掉，等真有需求再写。

### 数据安全验证

```
before=1796142438 after=1796142438
真实库未被测试修改 ✅
integrity_check: ok
projects 3
```

测试全程只碰临时副本，真实库的 mtime 一秒未变。

**当前**：新测试 **168 项**绿、legacy 252 项未动、lint/knip/typecheck/build 全过。

### P4 进展（第 12 轮，2026-12-02）

**项目模块端到端跑通**：Drizzle 仓储 + NestJS 控制器 + 全局错误过滤器。

| 新文件 | 作用 |
|---|---|
| `api/src/modules/project/project.repository.ts` | 7 个仓储方法，错误语义照抄 legacy |
| `api/src/modules/project/project.controller.ts` | 6 条路由 |
| `api/src/modules/db/db.module.ts` | 进程级单例连接（Global） |
| `api/src/common/http-error.ts` | HttpError / badRequest / notFound |
| `api/src/common/legacy-exception.filter.ts` | **把异常转成 legacy 响应形状** |
| `tests/api/project-repository.test.ts` | 12 项 |
| `tests/api/project-e2e.test.ts` | 8 项真实 HTTP |

### 抓到两个「编译能过、测试也能过，但线上必炸」的问题

**① Drizzle 的相关子查询不写表名，条件静默退化**：`sql\`(SELECT COUNT(*) FROM cases c WHERE c.project_id = ${projects.id})\`` 会被渲染成 `WHERE c.project_id = "id"`，SQLite 把 `"id"` 绑到内层表 cases.id，条件退化成 `c.project_id = c.id`。实测 3 个项目全部返回同一个 case_count（恰好等于第一个项目的真实值），不报错、只是数字全错。legacy 用 `p.id`（外层有别名）所以没事。修法：写全表名 `projects.id`。

**② 错误响应形状不一致，前端所有 toast 会变 undefined**：legacy 的 app.mjs:85 返回 `{ error, code, details? }`，Nest 默认 `{ statusCode, message }`。前端读 `body.error`。我上一版 e2e 断言的是 `body.message`，**恰好因为 Nest 默认形状而通过** —— 测试写错了。写了 LegacyShapeExceptionFilter 后改成断言 `body.error`。

### 修掉的三个自身问题

1. 重复的 re-export 块（open.ts 里同一段写了两遍）。
2. `void cases; void images; ...` 占位 —— 为「让 import 看起来被用到」写的伪代码，删掉。
3. `writeMigrationReport` / `badRequest` 无人调用 —— 前者删掉，后者改成真在仓储里用上。

**当前**：新测试 188 项绿（本轮 +20），legacy 252 项未动，lint/knip/typecheck 全过，真实库 integrity_check ok / 3 项未变。

### P4 进展（第 13 轮，2026-12-02）

**分区模块接上 core 算法**，P2 搬好的纯函数第一次有了真实调用方。

| 新文件 | 作用 |
|---|---|
| `modules/zoning/zoning.service.ts` | 读库 → 调 core → 落库 → 写链 |
| `modules/zoning/zoning.controller.ts` | 8 条路由（含 SVG 输出） |
| `modules/project/chain.service.ts` | 思维链追加/列表/删除 |
| `modules/chain/chain.controller.ts` | 3 条路由 |
| `tests/api/zoning-e2e.test.ts` | 11 项 |

**这一轮的核心决定：不在 api 层重算任何几何。**

`zoning.service` 里没有一处 `Math.round` 是自己发明的 —— 全部来自 `@archai/core`：`planZones` / `normalizeZones` / `buildSvg` / `zoneFillNote` / `ZONE_PALETTE`。如果这里再算一遍，就等于有两份真源，迟早分叉，而 P2 的字节级对照也就白做了。

为此把 `PALETTE` 从 core 的模块私有常量提升为 `ZONE_PALETTE` 导出：api 落库时给分区上色必须与算法生成的完全一致，否则同一份数据在算法路径和落库路径会得到不同颜色。

### 三条业务规则被显式保住（都有注释说明为什么不能简化）

**① 面积口径：只有尺寸「真的变了」才重算**

客户端每次保存都会带上当前宽高。若按「带了就重算」处理，像 100×50 但实际用地 6000 m² 的非矩形基地，每存一次就被拉回 5000，用户在面积框里填的数悄悄丢了。

**② 复制是「拷贝当前这份」，不是「重新生成」**

早先 `duplicate` 调 `create({ brief: '' })`，会把用户改过的分区整份丢掉，换成一堆通用规则生成的「主体功能 / 辅助空间」。

**③ 未知 kind 落回 `note`，不让整条记录写不进去**

前端传了脏值应该降级，不该 500。

### 修掉的自身问题

1. **`export { sql }` 残留 + `void boxW` 占位** —— 又是「为了让 lint 闭嘴」写的伪代码，删掉并改成真注释。
2. **三处 `let x = []` 初值被 try/catch 覆盖** —— 死代码，去掉初值让 TS 保证两条分支都赋值。
3. **一条空壳断言** —— 「生成分区会写链」原本只断言 `body === null || Array.isArray(body) || typeof body === 'object'`（恒真）。既然 chain 服务已经在，就接上真路由，改成验证 `kind === 'zoning'`、`ref_type`、`ref_id > 0`、seq 递增。

**当前**：新测试 **199 项**绿（本轮 +11），legacy 252 项未动，lint/knip/typecheck 全过，真实库 `integrity_check: ok` / 3 项未变。

### P4 进展（第 14 轮，2026-12-02）

**体块模块接上全部导出格式**，P2 搬好的 OBJ / DXF / IFC / 剖面 / 表皮第一次有了真实 HTTP 出口。

| 新文件 | 作用 |
|---|---|
| `modules/massing/massing.service.ts` | 读库 → 调 core → 落库 → 写链 |
| `modules/massing/massing.controller.ts` | 13 条路由（含 4 种文件下载） |
| `tests/api/massing-e2e.test.ts` | 13 项 |
| `tests/unit/migration-coverage.test.ts` | **搬迁完整性自动检查** |

### 抓到上一轮的一个谎：P2 其实没搬完

上一轮我写「P2 全部完成，29/29」。这一轮写 massing service 时才发现 **core 里没有 `normalizeBlocks`** —— 它在 legacy `massing.mjs` 里是导出函数，我漏搬了。

这不是「记错」，是**没有机制保证我说的是真的**。手工维护「搬了哪些」的清单，迟早漏。

所以这一轮加了 `tests/unit/migration-coverage.test.ts`：

```ts
// 递归读 server/src/services 下每个 .mjs 的 export function / export const，
// 逐个断言 core 里有同名导出；没有就必须在 NOT_YET_PORTED 白名单里写明原因。
const missing = [];
for (const file of files) { ... if (!Object.hasOwn(core, name)) missing.push(...); }
expect(missing).toEqual([]);
```

它立刻抓出四个我漏掉的导出：`normalizeBlocks`、`layoutGraph`、`DEFAULTS`、`pdftext` 的三个函数。

**白名单不是「跳过」**，每条要写原因，而且有第三条测试验证白名单里的文件真实存在（防止条目过期后静默跳过）。

### 两次「传了假数据比不传更糟」

**① `siteOfMassing` 传了「宽深都为 null 的假分区」**

我第一版为了类型顺手这样写：

```ts
siteOfMassing({ rules: current.rules }, { site_w: null, site_d: null, site_area: null, site_data: {} } as never)
```

这会让 `siteOf` 回落到 80×60 默认值，**绕过 `rules.site` 里的真实基地快照**。而 legacy 的注释里明确写着这个坑：「早先这里一律回落到 80×60，结果导出的 OBJ 红线、轴测底图、规则里的容积率全部按假基地算」。

改成查分区、查到就传、查不到传 `null` 走快照。

**② `deriveBlocks` 只传了宽深，没传 `zones`**

结果 400：「这个分区里没有可建体量（只有广场或绿地）」。因为 `deriveBlocks` 要读 `zones` 才能出体块。我是照着 `siteOf` 的参数顺手写的，没看 `deriveBlocks` 的真实需求。

两次都是「类型对了、语义错了」。`as never` 和 `as unknown as` 是这个模式的高危信号：它们在关闭检查，而不是解决问题。

### 修掉的自身问题

1. **为了过 knip 而加的别名导出** —— 我给 `FACADE_DEFAULTS` 加了 `export const DEFAULTS = FACADE_DEFAULTS`，只为让搬迁检查对上原名。这正是「为工具写代码」。改成检查里一张 `RENAMED` 映射表。
2. **注释里说「保留入参但不解构」，实际仍解构了 `brief`** —— lint 抓住。

**当前**：新测试 **216 项**绿（本轮 +17），legacy 252 项未动，lint/knip/typecheck 全过，真实库 `integrity_check: ok` / 3 项未变。

### P4 进展（第 15 轮，2026-12-02）

**设置 / 素材 / 附件三个模块接上**，后端从「只有产物链」变成「有完整配置与文件能力」。

| 新文件 | 作用 |
|---|---|
| `config.ts` | 运行配置 + 路径解析（ROOT 由调用方给） |
| `modules/settings/*` | 设置与密钥分离（settings.json / secrets.json 0600） |
| `modules/asset/*` | 素材库 CRUD + 写链 |
| `modules/attachment/*` | 上传/下载/读正文 + 扩展名黑名单 |
| `modules/attachment/pdftext.ts` | 零依赖 PDF/DOCX 文本抽取 |
| `tests/api/three-modules-e2e.test.ts` | 16 项 |

### 三个真实修复

**① DI 令牌归属错了**

`CHAIN_SVC` 原来定义在 `zoning.tokens.ts` 里，但它的 provider 归 ChainModule。资产模块要注入奶思维链，就得 `import from '../zoning/zoning.tokens'` —— 读代码时完全看不出依赖关系，运行时直接报 `Nest can't resolve dependencies`。

搬到 `chain/chain.tokens.ts`，让每个模块显式 `imports: [ChainModule]`。**依赖要能从模块文件本身读出来**，不能靠运行时报错才知道。

**② 流式下载在出错时无法改状态码**

第一版用 `createReadStream`。问题：头一旦发出，中途读盘失败就没法返回 404 —— 会变成一个「200 但内容是空的」坏响应。30MB 上限 + 单用户本地应用，读进内存更简单也更安全。

**③ ESLint 配置缺两条该有的规则**

- `ignoreRestSiblings: true` —— `const { apiKey: _x, ...rest } = s` 是「有意丢掉某字段」的标准写法，不该报未使用。
- `no-control-regex` 对 `pdftext.ts` 关闭 —— PDF 按字节匹配控制字符是格式决定的，注释里写清楚「这是防御性的，不是笔误」，比全局关掉更准确。

### 两条安全规则被显式保留

**附件扩展名黑名单**：`.html / .svg / .js / .css / .xml` 等一律拒收。只看 `Content-Type` 不够——上传方声明 `application/octet-stream` 就能绕过，而下载接口是按文件名后缀推 MIME 的。

**密钥永远不回显**：`/settings` 只回 `hasKey` / `hasToken` 布尔值。测试里断言了 `JSON.stringify(body)` 不含 `apiKey`，以及 `settings.json` 文件里不含明文 key。

**当前**：新测试 **232 项**绿（本轮 +16），legacy 252 项未动，lint/knip/typecheck 全过，真实库 `integrity_check: ok` / 3 项未变。

### P4 进展（第 16 轮，2026-12-02）

**风格 + 备忘两个模块接上**，P4 只剩 `cases` 与 `agent`。

| 新文件 | 作用 |
|---|---|
| `modules/style/*` | 规则评估（算法在 core，api 不重算） |
| `modules/memo/*` | 备忘 CRUD + 提问端口（P5 才接 AI） |
| `tests/api/style-memo-e2e.test.ts` | 10 项 |

### 抓到一个既有缺陷：legacy 测试在抢你的真实库

这一轮的闸门突然报 `# tests 243 / pass 242 / fail 1`，但单独重跑三次又全绿 252。查下去发现是既有问题，不是我引入的：

`test/*.test.mjs` 共 31 个文件，其中 **18 个没设 `ARCHAI_DATA_DIR`**，于是共享 `server/data/archai.sqlite`。`node --test` 默认**并行跑文件**，多个进程抢同一个库 → `database is locked` → `server/src/db.mjs:40` 的 `process.exit(1)` → 整个测试文件直接死。

计数从 252 掉到 243 / 242 的差额就是被吞掉的用例。

**两层伤害**（和 P2 第 7 轮那次同一个病根）：
1. 验收信号不可信 —— 绿不绿看运气
2. **测试在读写真用户的数据库**

**修法不动任何测试文件**（我承诺过 legacy 一行未改）：只改 `package.json` 的脚本，给它一个临时目录 + 串行：

```json
"test:legacy": "ARCHAI_DATA_DIR=$(mktemp -d -t archai-legacy) node --test --test-concurrency=1 test/*.test.mjs"
```

连跑 4 次全部 252/252。

### 一条「宁可报未接，也不假装成功」的接口

`POST /memoranda/ask` 需要模型。P5 之前没有实现，所以它返回 **503 + 明确文案**，而不是：

- 返回一句编造的「建议」（用户会当成真答案）
- 或返回 200 空对象（前端看起来一切正常）

测试还断言了**问题不该被悄悄写进库**：503 之后，那条问题不应出现在备忘列表里。半成品接口最坏的行为是「假装成功」。

**当前**：新测试 **242 项**绿（本轮 +10），legacy 252 项未动（连跑 4 次稳定），lint/knip/typecheck 全过，真实库 `integrity_check: ok` / 3 项未变。

### P4 主体完成（第 17 轮，2026-12-02）

**案例模块接上**，P4 的 9 个业务模块全部就位。

| 新文件 | 作用 |
|---|---|
| `core/src/metrics/classifier.ts` | 维度定义 + 关键词打分（纯函数） |
| `modules/case/case.service.ts` | 案例 CRUD + 分类 + 图片去重 |
| `modules/case/case.ports.ts` | AI 打分与网页抓取两个端口 |
| `modules/case/case.controller.ts` | 7 条路由 |
| `common/parse-json.ts` | **JSON 列解析，收敛十处重复** |
| `tests/unit/classifier-parity.test.ts` | 4 项 |
| `tests/api/case-e2e.test.ts` | 12 项 |

### 两个端口，而不是两个直接 import

案例模块要 AI 打分与网页抓取。两者都是 IO，都不能进 core。做成接口注入：

```ts
export interface CaseAiPort { isOffline(): boolean; classify(...): Promise<...>; }
export interface CaseCrawlerPort { fetchCase(url): Promise<...>; }
```

好处有三条，每条都真的用上了：

1. **P5 接 AI、之后接抓取时只换实现**，服务结构不动
2. **测试能注入假实现**，不必起网络、不必有 API Key
3. **端口缺失时能明确报未接**：`POST /cases/fetch` 返回 503「网页抓取未接入」，`classify` 自动退回关键词路径

第 3 条最重要。如果直接 `import { fetchCase }`，那么没配抓取能力时只有两种结局：运行时崩，或者静默返回空。

### 一个我写了十次的模式，这轮才收敛

lint 在 `case.service` 里第三次抓到同一个写法：

```ts
let tags: unknown = [];        // 初值必被覆盖 → no-useless-assignment
try { tags = JSON.parse(...); } catch { tags = []; }
```

我去 grep 了一下，**这个模式在五个 service 里出现了十次**。每次我都只修当前那处，下次换个文件又写一遍。

抽成 `common/parse-json.ts` 的 `parseJsonColumn(raw, fallback)`，五处全换掉。

**反复被同一个 lint 规则抓到，说明不是笔误，是缺少一个抽象。** 只修那处等于把问题留到下一次。

### 分类器的搬迁对照

维度定义（八个维度、三十多个关键词）是**设计知识**，不是随手写的字符串表。所以对照测试断言的是逐项相等：

```ts
expect(normalize(CASE_SHAPE_DIMS)).toEqual(normalize(legacyShapeDims));
expect(normalize(CASE_FUNCTION_DIMS)).toEqual(normalize(legacyFnDims));
```

关键词表被悄悄改动，分类结果就会变，而没有任何报错。这类「知识型常量」必须逐项锁定。

另外 `classificationFromAi` 只接受定义内的标签，模型给了别的词就退回启发式 —— **宁可给可复现的近似，也不写进前端不认识的值**。

**当前**：新测试 **258 项**绿（本轮 +16），legacy 252 项未动，lint/knip/typecheck 全过，真实库 `integrity_check: ok` / 3 项未变。

### P4 全部业务模块完成（第 18 轮，2026-12-02）

**图片与辩论接上**，14 个模块、64 条路由全部就位。

| 新文件 | 作用 |
|---|---|
| `core/src/metrics/images.ts` | 候选提取 / 关键词分组 / 自动归类（纯函数） |
| `core/src/metrics/presets.ts` | 站点专项提取规则 |
| `modules/image/*` | 图片 CRUD + 缓存（fetcher 端口） |
| `modules/debate/*` | 四维辩论（AI 端口，离线模板标注 offline） |
| `tests/unit/images-parity.test.ts` | 5 项 |
| `tests/api/image-debate-e2e.test.ts` | 10 项 |
| `tests/api/image-dedupe.test.ts` | 4 项 |

### 三个真 bug，都是「同一段逻辑写了两份」造成的

**① 去重条件漏了 `case_id`，变成全局去重**

`CaseService.addImage` 里我自己写了 INSERT，`WHERE fingerprint = ?` 没带 case。legacy 是「同一案例内去重」——不同案例引用同一张图是合理需求。

**② 同一段逻辑两份实现，立刻分叉**

`ImageService.add` 写对了（带 case_id），`CaseService.addImage` 写错了。两份代码跑同一条数据会得到不同结果。

修法不是修其中一份，是**让 `CaseService` 不再自己插库**，改用 `ImageService`（通过 `ImagePort` 注入）。同一件事只能有一份实现。

**③ `fingerprint` 列根本没写进库**

`add()` 里查 `WHERE fingerprint = ?`，但 INSERT 时漏了 `fingerprint` 字段，库里全是空串 `''`。后果：**去重功能完全失效**，抓同一页面两次会得到双份图片。

这条是「同一案例内同一张图算重复」的测试先过了，我以为是好的——其实那条过是因为第二次查到的是 `'' = fp`... 不对，是因为它在 `case_id + fingerprint` 双条件下才暴露。直接查库看到 `fingerprint: ""` 才确认。

**教训：断言「重复返回 duplicate」通过了，不等于 fingerprint 写对了。** 得有一条专门验证「存进去的是什么」。

### 图片管线进 core 的边界

进 core：`extractImageUrls` / `scoreGroups` / `autoTag` / `groupStoryboard` / 站点预设。都是字符串处理，无 IO。

留 api：`fingerprint`（要 `node:crypto`）、缓存落盘、网络下载。

对照测试锁住了五件事：图组定义逐项相等、HTML 提取在 8 种写法上一致、pickTag 过滤一致、autoTag 在 6 个边界上一致、三个站点预设的判定一致。

### 辩论的离线模板必须标注

没有 AI 时用模板生成四个维度的 support/oppose。每条都带 `offline: true`，`model` 记作 `'offline'`，`confidence` 为 0。

这不是格式洁癖：模板里的句子读起来像真判断（「结构体系与模数可以先按常规做法落地」），不标注就会被当成模型的结论。

**当前**：新测试 **277 项**绿（本轮 +19），legacy 252 项未动，lint/knip/typecheck 全过，真实库 `integrity_check: ok`。

### P4 完成（第 19 轮，2026-12-02）

**/meta 补全 + 静态托管接上**，新后端可以完全替代 legacy 了。真启动冒烟通过。

| 新文件 | 作用 |
|---|---|
| `configure-app.ts` | **线上与测试共用的装配**（分 init 前后两段） |
| `modules/static/mount-static.ts` | 前端产物托管 + SPA 回退 |
| `modules/debate/debate-dims.ts` | 辩论维度表（meta 与服务共用一份） |
| `tests/api/meta-static-e2e.test.ts` | 11 项 |

### 抓到三个装配顺序 bug，表现都是「404 但没有报错」

**① `setNotFoundHandler` 撞车**

```
Error: Not found handler already set for Fastify instance with prefix: '/'
```

Nest 在 `app.init()` 里注册自己的 `notFoundHandler`。我把它放在 `onModuleInit` —— 太早。改到 init 之后仍然撞：Fastify 每个 prefix 只允许一个。

最终改用**通配路由** `/*`。find-my-way 里静态路由优先级更高，所以 `/api/v1/...` 永远先匹配，不会被抢。

**② `setGlobalPrefix` 在 init 之后调用 → 全部接口 404**

我把装配抽成 `configureApp` 之后，把 `setGlobalPrefix` 和静态托管放在了一起（init 之后）。结果：

```
/api/v1/health 404 {"message":"Cannot GET /api/v1/health"}
/api/v1/meta   404 {"message":"Cannot GET /api/v1/meta"}
```

**路由表是在 `init()` 时建立的**，之后再设前缀不会作用于已注册的 controller。

修法：把装配拆成 `configureAppBeforeInit`（前缀 + 过滤器）与 `configureAppAfterInit`（文档 + 静态）。注释里写清为什么必须这个顺序。

**③ 测试自己写装配 → 测的不是线上那份**

7 个 e2e 测试各自写了一遍 `setGlobalPrefix` + `useGlobalFilters`。这意味着：线上少一行过滤器，测试照样全绿。

全部改成调 `configureAppBeforeInit/AfterInit`。**这是这轮结构上最重要的一步**——装配只有一份，测试才等于验收。

### /meta 缺失会静默毁掉界面

`/meta` 是前端**所有**下拉框、标签、分组表的唯一来源。我之前只返回 `stages`，缺 9 个维度表。

后果不是报错，是**对应界面的选项整片空白**——用户会以为功能没做。

补全后加了逐项断言（10 个键都必须存在、每个数组都非空、`shapeDims` 必须含「大体块」这类实际值）。

### 静态托管的三条约束（每条都有对应测试）

1. **路径穿越**：解析后必须仍在 root 之内，`/assets/../../archai.sqlite` 不能读到数据目录
2. **API 永不回退**：`/api/v1/nope` 必须仍是 JSON 404——换成 HTML 前端会解析失败
3. **缺失的静态资源是真 404**：`/assets/x.js` 拼错时不回退 index.html，否则浏览器报 `Unexpected token '<'`

第 3 条最容易漏：不加判断的话，任何拼错的资源路径都会返回 200 + HTML，浏览器报一个和真实原因无关的语法错误。

### 真启动冒烟

```
--- health        200 application/json
--- meta          200 (含 stages)
--- 未知 API      404
--- 前端路由      200
--- projects      []
Nest application successfully started
```

**当前**：新测试 **288 项**绿（本轮 +11），legacy 252 项未动，lint/knip/typecheck 全过，真实库 `integrity_check: ok`。

### P5 起步：Agent 工具契约与闸门（第 20 轮，2026-12-02）

**工具注册表进 core，执行器在 api，闸门是唯一入口。** 用户那句「能使用算数功能，但不能修改算法」落成了类型约束。

| 新文件 | 作用 |
|---|---|
| `core/src/agent/tools.ts` | 9 个工具定义 + 三档分级 + 闸门 |
| `api/modules/agent/agent-tool.executor.ts` | 把契约接到真实服务 |
| `tests/unit/agent-tools.test.ts` | 12 项契约检查 |
| `tests/api/agent-executor.test.ts` | 11 项行为检查 |

### 「第四级不存在」比「第四级被拒绝」更可靠

P1 已有四档定义（read / compute / write-data / **forbidden**）。我这轮一开始又定义了一份并删掉 forbidden —— 自己造成分叉。

正确的处理是**分开表达两件事**：

```ts
// 四档是完整的能力清单，forbidden 用来解释「为什么没有」
export const CAPABILITY_TIERS = ['read', 'compute', 'write-data', 'forbidden'] as const;

// 工具只能挂前三档：forbidden 不是一个可执行的档位
export const TOOL_TIERS = ['read', 'compute', 'write-data'] as const;

// 编译期保证前者是后者的真子集
const _tierSubset: ToolTier extends CapabilityTier ? true : never = true;
```

**为什么不是「拒绝 forbidden 调用」**：一个能到达算法内部参数的工具，只要模型想得出办法就能改。唯一可靠的边界是**不提供入口**。

所以 `FORBIDDEN_SURFACES` 不是黑名单，是设计说明——列出四类不该存在的东西，每类写清「为什么没有这个工具」。测试断言每条 reason 都要超过 10 个字：

```
✗ 「越出应用边界」   ← 六个字，没解释任何事
✓ 「Agent 是应用内的操作者：它的权限应当恰好等于用户在界面上能点的按钮，多一点就越界」
```

### compute 档的核心约定：算完不落库，测试直接查库验证

```ts
const before = raw.prepare('SELECT COUNT(*) FROM zonings').get();
await exec.run('compute_zoning', { projectId });
const after = raw.prepare('SELECT COUNT(*) FROM zonings').get();
expect(after.c).toBe(before.c);   // 一条都不能多
```

这条测试是刻意的：如果只断言「返回了 zones」，那么实现里顺手写一次库也能过。**必须查库才能证明 compute 真的没写。**

### 按想象中的 API 编程，编译器抓了七处

写 `check_constraints` 时我凭印象用了：

```ts
checkConstraints(blocks, builtRect, { maxHeight: 0 })
report.violations
built.h
```

真实签名是 `checkConstraints({ site, setbacks })` → `{ rect, conflicts, ok }`，字段是 `d` 不是 `h`，也没有 `violations`。

更值得说的是：**真实的 `checkConstraints` 只检查「退线后还剩多大地方」，不检查体块是否越界。** 我原本会报一个「合规」而其实没查体块。改成两件都做：

```ts
const report = checkConstraints({ site, setbacks });
const outside = massing.blocks.filter((b) => 越出 report.rect);
return { ok: report.ok && outside.length === 0, blocksOutOfBounds: [...] };
```

测试用「四周退线 30m」把 60×40 的基地收到极小，断言 `movedOut > 0` —— 如果只调 `checkConstraints` 不查体块，这条测试会红。

**当前**：新测试 **311 项**绿（本轮 +23），legacy 252 项未动，lint/knip/typecheck 全过，真实库 `integrity_check: ok`。

### P5 完成（第 21 轮，2026-12-02）

**AI 端口 + Agent 主循环 + HTTP 出口接上**，17 个模块、66 条路由。

| 新文件 | 作用 |
|---|---|
| `modules/ai/ai.config.ts` | 三种出口解析（离线 / OpenAI 兼容 / 账号） |
| `modules/ai/ai.service.ts` | 唯一网络出口 + 错误分类 + 脱敏 |
| `modules/agent/agent.runner.ts` | 工具调用循环 + 解析 + 摘要 |
| `modules/agent/agent.controller.ts` | `/agent/tools`、`/agent/run` |
| `tests/api/ai-service.test.ts` | 24 项 |
| `tests/unit/agent-parse.test.ts` | 15 项 |
| `tests/api/agent-e2e.test.ts` | 4 项 |

### 三个从 legacy 抄下来时改掉的错误处理

**① 轮次用尽后不再调一次模型要总结**

legacy 是：

```js
if (!reply) {
  const final = await generate({ prompt: transcript + '\n\n轮次用尽。基于上面的工具结果给出最终答复' });
  reply = final;
}
```

这次调用**同样可能编数**——而且它带着「基于上面的工具结果」的提示，读起来比工具输出更权威。

改成直接给可核对的执行轨迹摘要，并声明没有结论：

```
（已用满 6 轮，没有得出结论。下面是实际执行过的步骤，没有额外推断。）
- compute_zoning：算得 5 个（未保存）
- save_zoning：分区 7，5 个，2400 ㎡
```

**② 错误详情里的 key 必须脱敏**

有的网关会在错误信息里回显请求头。legacy 直接透传 `data.error.message`。加了 `redact()`：

```ts
out.split(apiKey).join('***');
out.replace(/\bsk-[A-Za-z0-9_-]{6,}/g, 'sk-***');
```

测试断言 `message` 不含原 key、且含 `***`。**这是唯一一处「key 可能离开进程」的路径**，不堵就是泄密。

**③ 空问题返回 400 而不是 500**

我先写的是 `throw new Error('问题不能为空')`，过滤器归成 500 +「服务器内部错误」。用户输入为空是 400，且应保留原文。

这条是**测试先写对、代码先写错**发现的——如果我按「测试记录当前行为」写（断言 500），这个缺陷就会被固化成「预期行为」。

### 传输层做成端口

`ChatTransport` 是一个只有 `post` 的接口。默认实现抛 503（离线不发包），测试注入假传输层：

```ts
const transport = fakeTransport({ ok: true, status: 200, text: wrap('答复') });
const ai = new AiService(settings, transport);
```

24 项 AI 测试全部离线跑完，覆盖：URL 拼装、请求体字段、Authorization 头、401/402/429×2/500 五种错误分类、脱敏、空内容、JSON 围栏解析。

### 只读模式在两层同时生效

`allowWrite: false` 时：
1. **提示词里不出现写类工具**（`availableTools` 过滤）——模型不会去调一个它知道会被拒的工具
2. **闸门仍然兜底**——即使模型从历史对话里学到一个工具名，执行时也会被拒

只靠第 1 层不够：模型可能从用户的话里猜出 `save_zoning`。只靠第 2 层也不够：会浪费一轮去试一个注定失败的调用。

**当前**：新测试 **354 项**绿（本轮 +43），legacy 252 项未动，lint/knip/typecheck 全过，真实库 `integrity_check: ok`。

### P6 完成（第 22 轮，2026-12-02）

**React 前端重写完成**：12 个视图、8 个阶段、真机冒烟零控制台错误。

| 新文件 | 作用 |
|---|---|
| `lib/api.ts` | 唯一出口，ApiError 带 status/code |
| `lib/router.ts` | hash 路由 + 阶段记忆 |
| `lib/queries.ts` | 全部读写钩子，写后自动失效 |
| `lib/types.ts` | 只声明界面真读的字段 |
| `components/*` | Button / Field / Card / Callout / ErrorNote / Layout / StageNav |
| `views/*` | 项目列表、项目壳、设置、Agent |
| `views/stages/*` | 八个阶段 |

### 三条前端铁律，每条都有对应代码

**① 前端不自己算数**

面积、层高、GFA、容积率全部来自后端。体块编辑器里我原本想「改层数时前端先算个新总高」，最后一版改成显示 `layers × floorH` 的**预览**，保存后仍以后端返回为准——因为后端的 `normalizeBlocks` 会夹紧到 2.2–8 m 层高，前端的即时算术可能和它不一致。

**② 阶段定义只在后端**

`StageNav` 从 `@archai/core` 的 `STAGES` 读（与 `/meta` 同源），**完成状态从 `/overview` 的 `stages` 读**。前端没有一行 `if (cases.length > 0) done = true` ——判定口径只在后端 `stageDone` 里定义一次。

**③ 离线与估算必须显眼标注**

`Callout` 被刻意做成显眼的一块而不是小字角标。用在三处：

- 辩论的离线模板（那些句子读起来像真判断）
- 分区的「几何估算不构成规范判定」
- Agent 的离线模式（「它不会操作工具，也不会给出真实结论」）

### 视觉 QA 抓到的问题

截图看 Agent 页时发现工具描述里有 `**几何估算，不构成规范合规判定**` ——**星号原样显示**。

`description` 是给模型看的纯文本，本来就不该带 markdown。改掉了。

**如果只跑测试不截图，这个问题永远发现不了**：文本内容是对的、测试断言也过，只是渲染出来多两个星号。

### 真机冒烟的覆盖范围

```
title: ArchAI Studio
h1: 项目
after create: /#/p/1/brief
brief saved ok
zoning svg: 1          ← 后端 SVG 嵌进页面
axo images: 1          ← 轴测图加载成功
settings h1: 设置
agent aside items: 13  ← 9 工具 + 4 forbidden 面
CONSOLE ERRORS: none
```

最后一遍走完八个阶段全部无白屏，控制台零错误。

### 清理掉的东西

knip 报 8 个未用导出 + 4 个未用类型。处理原则：

- **界面没做的功能直接删**：备忘的 3 个 hook、案例编辑的 1 个（八阶段里没有备忘的位置）
- **只在同文件用的去掉 export**：`qk`、`lastStage`、`routeToHash`、`Zone`、`MassingBlock`、`DebateRound`、`AgentTool`

没有留一个「以后可能用」的占位。

**当前**：新测试 **354 项**绿，legacy 252 项未动，lint/knip/typecheck 全过，web 构建 420KB / gzip 125KB，真实库 `integrity_check: ok`。

### P7 补齐真空缺（第 23 轮，2026-12-02）

**补上四个之前完全缺失的模块**：SSRF 守卫、网页抓取、成果包/备份、更新检查。19 个模块、73 条路由。

| 新文件 | 作用 |
|---|---|
| `api/common/net-guard.ts` | SSRF 守卫（IP 段判定 + 每跳重校验） |
| `core/metrics/crawler.ts` | 实体解码 / 去标签 / 标题正文提取 / 图片绝对化 |
| `api/modules/case/crawler.port.ts` | 走守卫的抓取实现 |
| `api/modules/package/*` | 成果包 + 整库备份 |
| `api/modules/update/*` | 版本检查（只检查不装） |
| `core/version.ts` / `core/export/format.ts` | 版本比较 / CSV 转义 / 链路 Markdown |
| 5 个测试文件 | +30 项 |

### 最严重的一次事故：转义被吃掉，正则静默失效

我用模板字符串生成 `net-guard.ts`。模板里的 `\d` `\.` 被当成未知转义序列，**反斜杠被吞掉**：

```js
// 我写的（本意）
const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/;
// 实际落盘的
const v4 = /(d{1,3}(?:.d{1,3}){3})$/;
```

后果：内嵌 IPv4 的 IPv6 地址（`::ffff:127.0.0.1`）**完全匹配不到**，于是被当成普通 IPv6 放行——**SSRF 守卫有一个洞，而且不报错。**

发现链条是这样的：先跑了对照测试，报出两个 mismatch（`::ffff:8.8.8.8`、`64:ff9b::8.8.8.8` 新实现判为拦截、legacy 判为放行）。我第一反应是「我的实现更严格，是好事」——**这个方向是错的**。然后我读了源码，看到那个正则。

**如果没写对照测试，这个洞会一直存在。** 而且它不影响任何正常功能：内网地址照样拦，只是「伪装成 IPv6 的内网地址」会漏。

补了 `source-integrity.test.ts`：直接断言源码文本里必须有 `String.raw` 形式的正则，且不能出现被吃掉反斜杠的坏形。这类损坏只有读源码本身能发现。

### 对照测试抓到我重建的 crawler 偏离 legacy 七处

| 我写的 | legacy 实际 |
|---|---|
| `fromCodePointSafe` 代理区返回原样 | 返回 `\ufffd` |
| `htmlToText` 只用 5 个块标签 | 还丢 `noscript` / `svg`，且按行 trim |
| `extractTitle` 顺序 og → twitter → title → h1 | **og → h1 → title**（我凭空加了 twitter，顺序也错） |
| `extractContent` 返回 `{content, description}` | 返回 `string`，且要剔 `nav/aside/footer/header/form` |
| `looksLikeIndexPage` 三条启发式 | 五条，且要检查 `hasArticle` 与站点名 |
| `hostOf` 去 `www.` | **不去**（预设表的键就是 `www.archdaily.com`，去掉全匹配不上） |
| `absoluteImageList` 不处理 SVG/ICO 与去重 | 要过滤、要按 query 去重、前后文转纯文本 |

七处全是「我以为应该是这样」。其中 `hostOf` 那条最要命：去掉 `www.` 会让**所有站点预设失效**，而预设决定抽哪些图片标签。

### 备份里不能有密钥 —— 断言方式也得对

我先写的断言是 `expect(raw.toString('latin1')).not.toContain('secrets.json')`，它失败了。

原因不是代码有问题：**README 正文里写着「包里没有 secrets.json」**，那个词当然出现。

改成从 zip 的本地文件头解析真实条目名：

```ts
function zipEntryNames(raw: Buffer): string[] { /* 读 PK\x03\x04 头 + nameLen */ }
expect(names).not.toContain('secrets.json');
expect(names.filter((n) => /secret|token|key/i.test(n))).toEqual([]);
```

**在整份字节里搜字符串是错的验证方式**——它既可能漏（压缩后文本不可见），也可能误报（说明文字里提到）。必须查结构。

### 成果包与备份都真机验证过

```
=== backup
content-type: application/zip     91010 字节
unzip -t → OK, OK   No errors detected
=== package（完整项目）
12 个文件 37409 字节：README / zoning.svg / zoning.json / massing.obj
  / massing-axo.svg / rules.json / blocks.json / massing-envelope.obj
  / properties.json / style.json / chain.md / indicators.csv
=== package（空项目）
X-Package-Missing 头点名四件：功能分区 / 体块 / 风格评估 / 思维链记录
```

缺件既进响应头（前端能立刻提示），也写进 README（用户解压后看得见）。

**当前**：新测试 **384 项**绿（+30），legacy 252 项未动，lint/knip/typecheck 全过，web 构建通过，真实库 `integrity_check: ok`。

### P7 收尾（第 24 轮，2026-12-02）

**`npm start` 已指向新栈**，legacy 降级为 `start:legacy`。补上最后一个安全缺口（Host / Origin 校验），并为四个此前没被对照测试盯住的模块建了回归网。

| 变更 | 内容 |
|---|---|
| `start` / `dev` | 指向新栈（原 `start:next` 改名） |
| `start:legacy` / `dev:legacy` | 保留，供对照 |
| `common/localhost-guard.ts` | Host + Origin 校验（DNS 重绑定 / 跨站写入） |
| `tests/helpers/inject.ts` | 11 个 e2e 共用的请求助手 + zip 条目解析 |
| 4 个对照测试 | properties / hints / levels / net-guard |

### 新栈完全没有 DNS 重绑定防护

这是本轮最要紧的发现。legacy 有 `security/localhost.mjs`，我在重写时**整块漏了**。

为什么这类缺口必须补：服务只监听 127.0.0.1，但**「只监听回环」不等于「只有本机能用」**。攻击页面可以让自己的域名先解析到自己的 IP，再改解析到 127.0.0.1——浏览器认为是同源，把响应原样交给攻击脚本，**用户的所有项目被读走**。

堵法有两层：

| 攻击 | 防线 |
|---|---|
| DNS 重绑定 | 校验 `Host` 头：真浏览器访问本机时只会是回环名或本机 IP |
| 跨站写入 | 对非 GET 校验 `Origin`，只放行同源与本机无 Origin（curl / 桌面壳） |

真机验证：

```
正常 Host          → 200
Host: evil.example.com → 403 {"error":"不接受来自 evil.example.com 的访问…","code":"forbidden_host"}
Origin: evil… + POST  → 403 {"error":"跨站写入被拒绝…"}
同源 Origin + POST    → 201
前端页面            → 200
```

### 测试助手的抽取：同一个 lint 命中出现 11 次

11 个 e2e 文件各写了一遍 inject 模板，且**每份都触发同一个 `no-useless-assignment`**（`let body` 初值必被 try/catch 两分支覆盖）。

重复出现的同一个 lint 命中说明**缺一个抽象**，不是十一处笔误。抽成 `tests/helpers/inject.ts` 之后：

- 非 JSON 响应不再硬 `JSON.parse`（会抛，而不是返回 null）
- `rawPayload` 的取法统一（二进制响应只有这个字段有内容）
- `zipEntryNames` 也移进来：断言「包里没有某文件」必须查条目名

抽取过程本身暴露了我的操作失误：全局替换时把**文本断言也改成了 `res.raw`**（Buffer），于是 `toContain('3DFACE')` 变成按字节比较数组。改成 `res.payload`（string）之后才对。

**这类错误的特征是测试报错信息是一串数字**：`expected [35, 32, 65, 114…] to include 'o site_boundary'`。看到数字数组就知道是 Buffer 被当字符串用了。

### 补了四块没有回归网的模块

| 模块 | 对照项 |
|---|---|
| `properties` | psetsForComponent / buildProperties / psetsSummary 逐字段相等 |
| `hints` | 常量、7 个纬度 × 5 个赤纬的太阳角与影长、三种提示函数 |
| `levels` + `levelstore` | 11 个标高命名、同标高合并、坏输入归一化、整层联动 |
| `net-guard` | 41 个地址判定 + 7 项实际拦截行为 |

`hints` 那条我一开始按「`sunAngle(lat, decl)`」写，实际 API 是 `winterNoonAltitude(lat)` —— 又是我按想象写接口。**编译器与测试各抓了一次。**

**当前**：新测试 **411 项**绿（+27），legacy 252 项未动，lint（含 tests）**零告警**，knip / typecheck 全过，`npm start` 真机验证 4 个入口全 200 + 守卫 403。

### P7 交付性修复（第 25 轮，2026-12-02）

**这一轮修的都是「功能都对但交付不出来」的问题。**

| 缺陷 | 后果 |
|---|---|
| `npm start` 不做构建 | 克隆下来直接启动 → 找不到 dist，起不来 |
| `tsc -b` 因 tsbuildinfo 静默跳过 | 构建「成功」但 dist 是空的 |
| 静态托管把 legacy `client/` 排在前面 | **新后端 + 旧界面**，看起来能跑 |
| 装 husky 会覆盖 `core.hooksPath` | 拆掉用户的 Ponytail Git 闸门 |

### ① tsc 增量缓存会让构建静默产出空目录

复现步骤很短：

```bash
rm -rf packages/core/dist        # 删产物
npm run build -w @archai/core    # 退出码 0
ls packages/core/dist            # 不存在
```

原因是 `tsc -b` 看 `.tsbuildinfo` 判断「要不要重新生成」。产物被删了但缓存还在，它认为无需重建，**静默什么也不做**。

接着 vite 报的错完全对不上原因：

```
Rolldown failed to resolve import "@archai/core" from ProjectView.tsx
```

修法：`build` 先跑 `clean`，把**产物与增量缓存一起清掉**，让 tsc 无条件重新生成。只删 dist 不删 tsbuildinfo 是不够的——这一点我实测验证过两次。

### ② npm start 服务的是旧前端

`resolveClientDir` 我写成了：

```ts
const candidates = [
  path.join(root, 'client'),              // legacy 在前
  path.join(root, 'packages', 'web', 'dist'),
];
```

于是 `npm start` 起来，`curl /` 返回的是 legacy 那套 HTML（`<html lang="zh-CN" data-theme="auto">`），而不是 React 产物。

**这类错误的特征是：所有接口都对、所有测试都绿**，只有人真的打开页面才看得出来。我是在跑交付冒烟时 curl 首页发现标题不一样的。

修法：新栈产物排第一，legacy 只在新前端还没构建时兜底；并加了三条测试锁住优先级。

### ③ 不装 husky 的原因

这台的 git 配置是：

```
core.hooksPath = /Users/sisia-mac/.git-hooks
```

那里装着 Ponytail 评审闸门（DSH 的 Git 安全线）。**`husky install` 会改写 `core.hooksPath`** —— 那不是「装了另一个钩子」，是「删掉了安全线」。

改成：脚本放 `scripts/pre-commit.sh`（进版本控制），安装器写 `.git/hooks/pre-commit`。全局闸门末尾会 `exec` 这个文件，**两层按顺序执行、互不覆盖**。

顺带把 husky 从依赖里删掉——它在当前配置下既无用又危险。

### 交付冒烟（全新构建 + 全新数据目录）

```
frontend=200   health=200   docs=200
package=200  size=37397   unzip -t → No errors detected
backup=200   size=103303  unzip -t → No errors detected
evil-host=403
```

**当前**：新测试 **417 项**绿（+6），legacy 252 项未动，lint / knip / typecheck 全过，真实库 `integrity_check: ok`。

### P7 最后两项（第 26–27 轮，2026-12-02）

**八点需求逐条落地完毕。** 新测试 **430 项**绿。

### ① 交付性缺陷（第 26 轮）

| 缺陷 | 后果 | 修法 |
|---|---|---|
| `npm start` 不构建 | 克隆后起不来 | `prestart: npm run build` |
| `tsc -b` 因 tsbuildinfo 跳过 | 构建成功但 dist 空 | `build` 前置 `clean` |
| 静态托管 legacy `client/` 排前面 | **新后端 + 旧界面** | 新栈产物排第一 |
| 装 husky 会覆盖 `core.hooksPath` | 拆掉 Ponytail Git 闸门 | 改写 `.git/hooks/pre-commit` |

**tsc 那条最隐蔽**：删 `dist` 留 `tsbuildinfo`，`tsc -b` 认为无需重建，**退出码 0 且什么也不做**。接着 vite 报的错完全对不上原因（`failed to resolve import @archai/core`）。只删 dist 不够，缓存必须一起清——我实测验证两次。

**服务旧前端那条最危险**：所有接口都对、所有测试都绿，只有打开页面才看得出来。我是在交付冒烟时 `curl /` 发现标题不一样抓到的。

**husky 那条不能照做**：这台 `core.hooksPath=/Users/sisia-mac/.git-hooks`，装着 Ponytail 评审闸门。`husky install` 会改写它——那不是「装了另一个钩子」，是「删掉了安全线」。改成脚本进 `scripts/`，安装器写 `.git/hooks/pre-commit`，全局闸门末尾 `exec` 它，两层按顺序执行。

### ② 四个算术工具（第 27 轮，对应第 5 点「能算数不能改算法」）

计划 §5.8 列了四个，这轮全部实现且都是 `compute` 档（算完不写库）：

| 工具 | 算什么 |
|---|---|
| `compute_area` | 矩形集合 → 基底 / 总建面 / 容积率 / 覆盖率 |
| `compute_budget` | 任务书 → 面积预算（可建面积、逐项差额） |
| `compute_shadow` | 纬度 + 高度 → 冬至太阳高度角与影长 |
| `compute_section` | 项目 + 切向 → 剖面切片与标高范围 |

现在工具分级：read 3 / compute 7 / write-data 3，共 13 个；forbidden 面 4 条。

`compute_area` 特意按**每块各自层数**展开，不是「总基底 × 平均层数」：`28×22×2 + 10×8×1 = 1312`，若按平均层数会算成 1044。测试锁住了这个差别。

### ③ 又一次「按想象的签名编程」，这次编译器抓了 7 处

```
hints.totalFloorArea  → 实际是 hints.totalGfa
result.summary        → 实际是 result.info / result.budget
result.items          → 实际是 result.zones
section.segments      → 实际是 section.sliced / .span / .range
defaultCut(site, blocks, dir) → 实际是 (site, dir, blocks)
buildSection(site, blocks, cut) → 实际是 (blocks, site, name, options)
```

**六处全是参数顺序或字段名记错。** 这类错误编译器一个不漏地抓了出来——如果这些是 `any`，就会变成运行时读到 `undefined` 然后算出 `NaN`。

### ④ 工具描述里的 Markdown 又回来了

截图验证时看到 `**只算，不写库**` 的星号原样渲染。上一轮修过一次，这轮新增工具又带进来了——因为**没有自动检查**，只靠我记得。

补了 `tool-descriptions.test.ts`：扫描全部工具的 description 与参数描述，出现 `**`、`__`、反引号、`#` 标题、链接语法就失败。

同一个错误犯两次说明：修好一处不等于建立防线。

### 八点现状

| 点 | 要求 | 证据 |
|---|---|---|
| 1 | 拆掉零依赖枷锁 | 三包直接依赖 16 个 |
| 2 | 完整前后端架构 | 后端 19 模块 73 路由；前端 12 视图 7 组件 |
| 3 | Agent 限于应用内功能 | 13 工具三档 + 4 条 forbidden 面 |
| 4 | 八阶段用 OSS 最小单元 | 计划 §5 逐项对照，已在实现中体现 |
| 5 | 能算数不能改算法 | compute 档 7 个（含 6 个 compute_*） |
| 6 | 前端用最常用的 | React 19.3 + Vite 8.4 |
| 7 | 先出方案、修完再说 | 计划文档 + 27 轮记录 |

**当前**：新测试 430 项绿，legacy 252 项未动，lint / knip / typecheck 全过，`npm start` 全新构建真机全链路通过，真实库 `integrity_check: ok`。

**唯一未做的**：legacy 三目录正式退役。`server/src` 被 20 个对照测试当参照物引用，删掉等于删掉对照基准——这一步需要先决定是冻存为 `legacy/` 还是接受失去对照，所以我停在这里。







（不含你审查与我返工的时间）。

---

## 5. 八个功能 × 开源最小可用单元

原则：**一个阶段只引一个库的一个能力**，用不上就退回自己写。每个都写清「用它的哪一部分」和「怎么退」。

### 5.1 任务书 —— 附件解析

| 现在 | 改成 | 最小单元 | 退路 |
|---|---|---|---|
| `pdftext.mjs` 250 行手写 PDF 抽取；docx 手写解析 | `pdfjs-dist`（58.1 M）+ `mammoth`（15.8 M） | 只调 `getTextContent()` 与 `extractRawText()` 两个函数 | 两者都只在附件路由里被调用；解析失败就退回「只存原始字节」（现在的行为） |

### 5.2 案例 —— 网页抓取与正文提取

| 现在 | 改成 | 最小单元 | 退路 |
|---|---|---|---|
| `crawler.mjs` 正则剥标签（142 行）+ `presets.mjs` 站点规则 | `cheerio`（33.8 M）+ `@mozilla/readability`（4.4 M） | cheerio 选图、readability 提正文，各一个函数；**SSRF 仍走现有 `net.mjs`** | 抓不到正文就退回现在的手动录入 |

### 5.3 辩论 —— 四维正反

保持现有 `debate.mjs` 的提示词与维度定义（这是产品资产），只把调用换成 AI SDK 的 `generateObject` + Zod 结构，替掉现在「要 JSON 再抽 JSON」的脆弱链路。

### 5.4 分区 —— 几何布尔

| 现在 | 改成 | 最小单元 | 退路 |
|---|---|---|---|
| 自写 `sliceRect` 递归二分 + 自写铺满校验 | `polygon-clipping`（1.7 M） | 只用它判断「区块之间是否重叠 / 是否越界」这一件事，作为**校验器**；切分算法本身保留 | 校验器算不出就退回现在的面积相加判定 |

> 这里刻意不用库替代算法：切分规则（临街带、后勤带、入口朝街）是产品资产，库给不了。

### 5.5 体块 —— 轴测渲染

| 现在 | 改成 | 最小单元 | 退路 |
|---|---|---|---|
| 前端 Canvas 手写等距投影（`iso.mjs` 236 行） | `three.js` + `@react-three/fiber` | 只做「盒子 + 轨道控制 + 点选拾取」三件事，光照用一套固定方向光 | 场景组件独立，退回 Canvas 只改一个组件 |

### 5.6 风格 —— 六维打分

保持确定性打分，新增图表用 `echarts`（10.5 M）的 radar 单项；不用整套图表库。

### 5.7 思维链 / 导出

- 思维链：保持追加式条目流，导出 Markdown 逻辑不变。
- **导出层抽成接口** `GeometrySink`（`obj | dxf | ifc | zip` 四个方法），现在的自研实现是默认实现，将来换库只加一个实现类。

### 5.8 Agent 的算数工具（对应你说的「能用算数」）

新增只读工具（**只读，不写库**）：

| 工具 | 干什么 | 底层 |
|---|---|---|
| `compute_area` | 给定矩形集合算基底、总建面、容积率 | `core/metrics` |
| `compute_budget` | 任务书 → 面积预算 | `core/metrics/area-budget` |
| `compute_section` | 给定切线算剖面交线 | `core/geometry/section` |
| `compute_shadow` | 给定纬度算日照高度角提示 | `core/metrics/hints` |

### 5.9 Agent 能力边界（对应你说的「只能操控应用内功能 / 不能改算法」）

四档，写进 `policy.ts` 并用测试钉死：

| 档 | 允许 | 例子 |
|---|---|---|
| `read` | 读项目、分区、体块、参考 | `list_projects` `get_project` `read_zoning` |
| `compute` | 只读算数，不改库 | 上面 §5.8 四个 |
| `write-data` | 改**用户数据**（分区、体块参数、思维链） | `plan_zoning` `set_block_geometry` `note_to_chain` |
| `forbidden` | **永不开放**：改算法、改代码、改设置里的模型地址、执行 shell、写文件系统任意路径 | — |

硬保证（三条一起才成立）：

1. 工具注册表是白名单，**没有**「动态注册工具」的入口。
2. `core` 的算法模块只被 `services` 引用，工具层拿不到，无法改写。
3. 测试里有一条 `assertToolSurface()`：工具数量、每档数量、禁止名一律断言，改一个就红。

---

## 6. 交付物清单（你审查时按这个验收）

| 编号 | 交付物 | 验收方式 |
|---|---|---|
| D1 | `refactor/app-architecture` 分支 | 可 checkout、可 `npm i && npm run dev` |
| D2 | 架构说明 `docs/architecture.md` | 一张包依赖图 + 每层职责 |
| D3 | OpenAPI 文档 | `/documentation` 可开，覆盖全部 45 组端点 |
| D4 | 测试报告 | Vitest 单测 + API 集成 + Playwright e2e，数字入 README |
| D5 | 迁移记录 | 旧库 → 新库的记录数对照表 |
| D6 | 回归对照 | 新旧两版 OBJ/DXF/IFC 字节级 diff 结果 |
| D7 | 安装包 | macOS arm64 + Windows x64 各一个，smoke 通过 |

---

## 7. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 算法搬迁时悄悄改了行为 | 数据/几何不对，用户看不出来 | 每个文件迁完立刻跑该文件的旧测试；**导出产物字节级 diff** 作为总闸 |
| 依赖引入后 Electron 打包变复杂 | 装不上/白屏 | 全栈依赖检查平台二进制：`better-sqlite3` 与 `sharp` 必须在 `electron-rebuild` 里过一遍；能不引 `sharp` 就不引（图片处理现在够用） |
| 老用户数据打不开 | 最严重 | P3 结束就做真实库副本的开关测试，不留到最后 |
| 重构期不能发版 | 用户拿不到新功能 | 分支独立，main 保持可发；中间不出版本 |
| 范围膨胀 | 做不完 | §8 明确列出本次**不做**的事 |

---

## 8. 本次**不做**（写死，避免膨胀）

- 不加新功能、不改产品交互、不改视觉风格。
- 不做多用户 / 登录体系（账号服务仍未部署）。
- 不改 `bridge/` 的 Python 实现，只改它对外的数据来源路径。
- 不引入 ORM 的迁移生成器自动改库（手写迁移，看得见）。
- 不做 i18n、不做主题系统扩展、不做移动端适配改版。

---

## 9. 关键验收脚本（写进计划，避免「凭感觉说一致」）

```bash
# 1) 新库能开旧数据
cp -R server/data /tmp/archai-legacy && \
  ARCHAI_DATA_DIR=/tmp/archai-legacy node apps/api/dist/main.js &
curl -s localhost:4399/api/v1/projects | jq 'length'

# 2) 导出字节一致（新旧两版对同一项目）
git stash && npm run export -- --project 3 --out /tmp/old
git stash pop && npm run export -- --project 3 --out /tmp/new
diff -r /tmp/old /tmp/new && echo "byte-identical"

# 3) 安全闸门仍在
curl -s -H 'Host: evil.example' localhost:4399/api/v1/health   # 期望 403
curl -s -X POST -H 'Origin: https://evil.example' \
  -H 'Content-Type: application/json' -d '{}' \
  localhost:4399/api/v1/projects                              # 期望 403

# 4) 工具面冻结
npm run test -- --grep "tool surface"
```

---

## 10. 需要你拍板的三件事（其余我按上面默认走）

1. **分支策略**：默认走 `refactor/app-architecture` 分支，main 不动。要不要我在本仓库就地开 worktree？
2. **TypeScript 严格度**：默认 `strict: true` + `noUncheckedIndexedAccess`，搬家时会冒出第一批类型错误，我顺手修；不接受的话我先关掉后者。
3. **依赖落地方式**：默认一次性按 §2 装齐（21 个直接依赖），而不是边做边加。这样 lockfile 只变一次，你审查时 diff 干净。

---

*本文件由 DSH 生成于 2026-12-01，未开工，仓库代码零改动。*
