# ArchAI Studio 深化问题清单与技术栈构建方案

> 日期：2026-12-04  
> 当前版本：1.3.0 / `refactor/app-architecture`  
> 本轮范围：**只实现前端主题原型；后端、数据库、桌面端、工程化改造均只出方案，不实施。**

---

## 1. 结论

ArchAI Studio 的核心价值已经成立：**确定性几何计算、本机数据、可回看的设计推导链、Agent 工具闸门**。1.3.0 的新架构方向也正确：`core` 负责纯计算，`api` 负责业务编排，`web` 负责展示。

现在最缺的不是“再加几个功能”，而是三层基础设施：

1. **一套能长期演进的 UI 设计系统**：当前新前端仍是迁移壳，页面能用，但没有统一的空间、组件、交互与响应式规则。
2. **一套前后端契约闭环**：OpenAPI、运行时校验、类型生成、契约测试尚未打通，前端手写类型会持续漂移。
3. **一套能支撑几何交互与 Agent 的工程体系**：当前分区是静态 SVG，体块是静态图片，Agent 是一次性请求；需要画布、3D、流式执行与可测试的交互层。

因此建议采用“**先定主题与设计系统，再固化应用骨架，然后逐阶段替换核心工作流**”的方式深化，不推倒重来。

---

## 2. 基线事实

### 2.1 当前技术栈

| 层       | 当前实现                                                     |
| -------- | ------------------------------------------------------------ |
| 前端     | React 19、TypeScript、Vite 8、Tailwind CSS 4、TanStack Query |
| 后端     | NestJS 11、Fastify 5、Drizzle ORM、SQLite / better-sqlite3   |
| 计算核心 | `@archai/core`，TypeScript + Zod，纯函数几何与导出           |
| 桌面端   | Electron 壳 + 本地服务                                       |
| 测试     | Vitest 315 项通过；legacy 测试入口已失效                     |
| 包管理   | npm workspaces                                               |

### 2.2 本轮验证

- Node 22.23.4 下：`npm run test:new` → **44 个文件 / 315 项全部通过**。
- `typecheck`、`lint:arch`、`knip` 通过。
- `npm run verify` 仍失败在 `test:legacy`：脚本引用 `test/*.test.mjs`，仓库中已无该目录。
- 默认 shell 的 Node 20 不符合项目 `>=22` 要求，并会导致 Vitest worker 崩溃；必须固定 Node 22。

---

## 3. 问题清单

### P0：先修，否则后续开发会被持续拖慢

| ID    | 问题                               | 证据                                                                                      | 影响                                               |
| ----- | ---------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------- |
| P0-01 | 测试入口与目录结构脱节             | `package.json` 的 `test:legacy` 指向 `test/*.test.mjs`，实际新测试在 `tests/**/*.test.ts` | `npm run verify` 永远无法作为统一门禁              |
| P0-02 | Node 版本未固定                    | 默认 `node -v` 为 20.20.2，项目要求 `>=22`                                                | 新人在本机跑测试会出现 worker `SIGSEGV`，难以复现  |
| P0-03 | 缺少前端测试体系                   | 仓库无 Testing Library、Playwright、Storybook stories                                     | 页面“能打开”但点不到、状态错、回归频繁             |
| P0-04 | 缺少 Error Boundary 与全局错误反馈 | `main.tsx` 只挂 QueryClientProvider，无错误边界、全局 toast、离线横幅                     | 单个组件异常可能白屏；用户不知道请求失败后该做什么 |

### P1：直接决定产品是否好深化

| ID    | 问题                         | 证据                                                                  | 影响                                                         |
| ----- | ---------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------ |
| P1-01 | 新前端没有设计系统           | `styles.css` 只有纸色与字体；大量 Tailwind 散落在视图里               | 页面风格靠复制，改一处 token 会牵动大量文件                  |
| P1-02 | 应用骨架过于单薄             | 顶栏 + 阶段侧栏 + 内容区，无命令面板、通知、快捷操作、响应式抽屉      | 难以承接后续 8 个阶段与复杂工具                              |
| P1-03 | 路由是手写 hash 解析         | `router.ts` / `use-route.ts` 自行解析字符串                           | 缺少类型化参数、嵌套布局、搜索状态、滚动恢复与代码分割       |
| P1-04 | API 类型手写维护             | `lib/types.ts` 与后端 DTO 分开维护                                    | 后端字段变化不能自动反映到前端，运行时才暴露                 |
| P1-05 | OpenAPI 未成为契约源         | 后端已有 Swagger，但仓库无生成脚本与前端客户端                        | 文档、类型、运行时校验三套口径容易漂移                       |
| P1-06 | 表单缺少统一校验             | Settings、分区、体块编辑器均手写 state 与 `Number()` 转换             | 空值、NaN、越界、错误提示不一致                              |
| P1-07 | 本地编辑状态可能与服务端脱节 | `useState(zoning.zones)`、`useState(massing.blocks)` 只在挂载时初始化 | 查询刷新、切换版本、保存后服务端纠正数据时，界面可能显示旧值 |
| P1-08 | 分区还不是真正可操作画布     | 新前端直接插入后端 SVG，仅提供表格编辑                                | 拖动、缩放、对齐、框选、撤销重做缺失                         |
| P1-09 | 体块只有静态轴测图           | `MassingStage` 使用 `<img src=...axo>`                                | 无法旋转、剖切、点选、实时调层高与退台                       |
| P1-10 | Agent 是一次性阻塞请求       | `/agent/run` 返回完整结果，前端只有“运行中”                           | 长任务无进度、不可取消、不可流式查看工具轨迹                 |
| P1-11 | 附件上传仍走 base64          | `queries.ts` 将文件转 base64，后端注释也标明是临时方案                | 大文件多占 33% 带宽与内存，容易卡顿                          |
| P1-12 | 可访问性基础薄弱             | `Label` 未关联 `htmlFor`，图标按钮缺少统一提示，表格窄屏仅横向滚动    | 键盘、读屏与小屏体验不完整                                   |

### P2：规模化前需要补的工程能力

| ID    | 问题                               | 建议                                                                       |
| ----- | ---------------------------------- | -------------------------------------------------------------------------- |
| P2-01 | 数据库迁移机制不清晰               | 当前有 Drizzle schema 和迁移测试，但未见 `drizzle.config` 与版本化迁移目录 |
| P2-02 | 几何测试以样例为主                 | 增加属性测试与黄金文件，验证“同一输入永远同一输出”                         |
| P2-03 | 导出测试偏 API 级                  | 增加 DXF/IFC/OBJ 的真实软件回读或解析器校验                                |
| P2-04 | 日志与可观测性弱                   | 加 requestId、结构化日志、耗时指标与错误分类                               |
| P2-05 | 桌面端安全与发布链路需制度化       | Electron 安全基线、自动更新、签名、崩溃报告                                |
| P2-06 | 仓库内大产物与历史材料仍会影响索引 | 建立项目外构建目录与统一 `.gitignore`，不把生成物当源码                    |

---

## 4. 新前端主题定稿

### 4.1 主题名称

**ArchAI Studio · Linework（线稿工作台）**

核心判断：它是一个“设计工作台”，不是“文档网站”。视觉应该服务于**画布、参数、证据与版本**，而不是装饰。

### 4.2 设计方向

- **深色导航轨 + 冷灰工作画布 + 白色面板**：与旧的米色纸张风格明确拉开。
- **蓝色只表示当前选择与主动作**：不让所有信息都抢注意力。
- **几何是主角**：画布占最大面积，检查器紧邻画布，指标卡只保留关键数字。
- **紧凑但不密恐**：桌面端以高密度专业工具为基准，移动端自动收起侧栏与检查器。
- **不使用大面积渐变、玻璃拟态、装饰插画**：保持可长期维护的工程感。

### 4.3 颜色 Token

| Token       | 值        | 用途               |
| ----------- | --------- | ------------------ |
| `--rail`    | `#0b1220` | 左侧主导航         |
| `--canvas`  | `#f3f5f8` | 工作区背景         |
| `--surface` | `#ffffff` | 面板与卡片         |
| `--ink`     | `#111827` | 主文字             |
| `--muted`   | `#667085` | 次级文字           |
| `--line`    | `#e4e7ec` | 分隔线             |
| `--accent`  | `#2563eb` | 选中、主按钮、焦点 |
| `--success` | `#059669` | 校验通过           |
| `--warning` | `#d97706` | 需要复核           |
| `--danger`  | `#dc2626` | 破坏性操作         |

### 4.4 字体与数字

- 字体：`Inter` / `SF Pro Text` / `PingFang SC` / 系统字体回退。
- 数字统一使用 `font-variant-numeric: tabular-nums`。
- 标题 26px，正文 14px，辅助信息 11–12px。
- 不使用衬线体作为主字体，避免回到旧版“纸张文档”气质。

### 4.5 布局基线

```text
72px 主导航 | 232px 项目/阶段 | 自适应工作区 | 304px 属性检查器
```

- 顶栏 `sticky`，不遮挡画布工具。
- 工作区采用“指标条 + 主画布 + 状态栏”。
- 检查器只显示当前选中对象，不堆叠全局设置。
- 1024px 以下隐藏检查器；760px 以下隐藏阶段侧栏。

### 4.6 组件规则

- 按钮：主按钮只出现一个；危险操作必须二次确认。
- 卡片：12px 圆角、1px 边框、极轻阴影。
- 表单：标签固定在上方，错误出现在字段下方。
- 表格：桌面端密集表格，移动端转卡片列表。
- 画布：选区、悬停、禁用、错误四种状态必须可区分。
- 动效：150–200ms，只用于状态反馈，不做表演性动画。

### 4.7 本轮主题原型

文件：`docs/2026-12-04-frontend-theme/theme.html`

已实现：

- 完整应用骨架：主导航、项目侧栏、阶段导航、顶栏、检查器。
- 分区工作台示例：指标卡、SVG 画布、分区点选、检查器联动。
- 阶段切换、视图切换、生成/导出反馈。
- 桌面与移动端响应式。
- 单文件自包含，无外部资源依赖。

**它只是主题与布局基线，不包含真实业务逻辑。**

---

## 5. 技术栈构建方案

### 5.1 总原则

1. **不推倒重来**：保留 React、Vite、NestJS、Fastify、Drizzle、SQLite、core 纯函数层。
2. **先契约，后页面**：OpenAPI / Zod 类型先稳定，再批量改页面。
3. **先设计系统，后业务组件**：所有新页面只能使用 token 与基础组件，不再散写样式。
4. **服务器状态与界面状态分离**：TanStack Query 管服务端数据，URL 管视图状态，React Hook Form 管表单。
5. **几何计算留在 core**：前端只负责交互与渲染，不复制面积、层高、GFA 算法。

### 5.2 前端技术栈

| 领域           | 保留                         | 新增 / 升级                                               | 说明                                                                                     |
| -------------- | ---------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 框架           | React 19 + TypeScript + Vite | —                                                         | 本地优先应用，不需要 Next.js / SSR                                                       |
| 路由           | 当前 hash 路由               | **TanStack Router**                                       | 类型化路由、嵌套布局、search params、代码分割；继续使用 hash 模式兼容静态托管与 Electron |
| 样式           | Tailwind CSS 4               | **CSS Variables + Tailwind Theme Mapping**                | token 单一真源，支持后续深色模式                                                         |
| 组件           | 自写 Button/Input/Card       | **Radix Primitives + 本地 shadcn 风格组件**               | 保留可控性，不引入重型 UI 框架                                                           |
| 服务端状态     | TanStack Query               | **OpenAPI 生成客户端**                                    | 用 `openapi-typescript` / `openapi-fetch` 替代手写类型                                   |
| 表单           | 手写 state                   | **React Hook Form + Zod**                                 | 与 core 共享 schema，统一校验与错误映射                                                  |
| 表格           | 原生 table                   | **TanStack Table**                                        | 用于案例、素材、版本、Agent 轨迹等数据视图                                               |
| 分区画布       | 后端 SVG                     | **第一阶段保留 SVG；第二阶段 Konva.js 或自绘 SVG 交互层** | 先做拖动、缩放、对齐、撤销重做，不急于上 3D                                              |
| 体块画布       | 静态 SVG 图片                | **Three.js + React Three Fiber + drei**                   | 旋转、剖切、点选、层高与退台实时预览                                                     |
| 反馈           | 页面内 ErrorNote             | **Sonner + 全局 ErrorBoundary + OfflineBanner**           | 统一 toast、错误恢复、离线提示                                                           |
| 命令与快捷操作 | 无                           | **cmdk**                                                  | ⌘K 命令面板，跳转阶段、生成、导出、打开设置                                              |
| 文档与组件预览 | 无                           | **Storybook**                                             | 主题 token、基础组件、复杂画布状态独立维护                                               |
| 单元测试       | Vitest                       | **Testing Library + jsdom**                               | 组件行为测试                                                                             |
| 接口测试       | Vitest API 测试              | **MSW**                                                   | 前端开发与测试不依赖真实后端                                                             |
| 端到端测试     | 临时脚本                     | **Playwright**                                            | 八阶段主流程、设置、Agent、桌面壳冒烟                                                    |
| 视觉回归       | 无                           | **Playwright Screenshot / Chromatic 二选一**              | 先本地截图基线，团队协作再考虑云服务                                                     |

### 5.3 前端目录建议

```text
packages/web/src/
├── app/                 # 应用装配、Provider、ErrorBoundary
├── routes/              # 类型化路由与布局
├── components/ui/       # Button、Dialog、Sheet、Toast 等基础组件
├── components/domain/   # MetricCard、StageNav、EvidenceBadge 等领域组件
├── features/
│   ├── projects/
│   ├── brief/
│   ├── cases/
│   ├── debate/
│   ├── zoning/
│   ├── massing/
│   ├── style/
│   ├── chain/
│   ├── assets/
│   └── agent/
├── lib/
│   ├── api/             # OpenAPI 生成客户端与封装
│   ├── query/           # Query / Mutation keys
│   ├── forms/           # 共享 schema 与 resolver
│   └── geometry/        # 仅渲染与坐标转换，不做业务计算
├── styles/
│   ├── tokens.css
│   ├── themes.css
│   └── globals.css
└── test/
```

### 5.4 后端技术栈方案（只规划）

**保留现有方向，不换框架。**

| 领域     | 方案                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------ |
| 框架     | NestJS 11 + Fastify 5                                                                            |
| 数据     | Drizzle ORM + SQLite；本机单用户场景下继续使用嵌入式数据库                                       |
| 计算     | `@archai/core` 保持纯函数、无 IO、可独立测试                                                     |
| 契约     | Zod schema 作为单一真源，生成 OpenAPI；前端类型与客户端从 OpenAPI 生成                           |
| 校验     | 在 Controller 边界做运行时校验，错误统一映射为 `{ error, code, details? }`                       |
| 日志     | Pino 结构化日志 + requestId；不记录密钥、令牌、完整用户材料                                      |
| 错误     | 建立错误码表：`VALIDATION_ERROR`、`NOT_FOUND`、`OFFLINE`、`AI_NOT_CONFIGURED`、`TOOL_BLOCKED` 等 |
| Agent    | 将 `/agent/run` 升级为 SSE 流式接口：`step`、`token`、`done`、`error` 事件；支持取消             |
| 文件上传 | 改为 raw body / multipart 流式写盘，设置大小、类型、哈希与超时限制                               |
| 长任务   | 导出若超过 500ms，引入 `jobs` 表 + 轮询/SSE；当前不提前上消息队列                                |
| 迁移     | 引入 Drizzle Kit 与版本化迁移；启动前自动备份，迁移失败可回滚                                    |
| 备份     | 保留整库备份；增加迁移前快照与恢复校验                                                           |
| 安全     | 继续强化 localhost guard、CSP、同源策略、Electron 隔离；不暴露公网                               |

### 5.5 测试策略

| 层级          | 工具                            | 覆盖重点                                 |
| ------------- | ------------------------------- | ---------------------------------------- |
| core 单元测试 | Vitest                          | 几何、面积、标高、导出确定性             |
| core 属性测试 | fast-check                      | 随机输入下不重叠、铺满、坐标范围、幂等性 |
| API 集成测试  | Vitest + Nest Testing           | 路由、校验、错误码、权限边界             |
| 契约测试      | OpenAPI snapshot / schemathesis | 前端类型与后端响应一致                   |
| 组件测试      | Testing Library                 | 表单、弹窗、检查器、状态切换             |
| 端到端测试    | Playwright                      | 新建项目 → 任务书 → 分区 → 体块 → 导出   |
| 视觉回归      | Playwright Screenshot           | 主题 token、关键页面、移动端             |
| 导出回读      | ezdxf / IFC 解析器 / OBJ 检查   | 单位、图层、实体、属性集                 |

### 5.6 工程化与 CI

- 固定 Node `22.x`，增加 `.nvmrc` / `.node-version`，CI 使用同一版本。
- 修复 `test:legacy`：要么删除过期入口，要么把 legacy 测试迁移到 `tests/legacy`。
- 脚本拆分为：
  - `test:unit`
  - `test:api`
  - `test:e2e`
  - `test:visual`
  - `verify`
- CI 顺序：安装 → 格式检查 → typecheck → lint → core 测试 → API 测试 → 前端测试 → build → Playwright。
- 继续使用 npm workspaces；只有构建图明显变慢后再考虑 Turborepo/Nx。
- 生成物、构建产物、演示视频、下载包继续移出源码索引范围。

---

## 6. 实施路线图

### Phase 0：基线修复（0.5–1 天）

> 状态：Node 固定与测试入口已落地；CI 门禁未建（见 9.3）。

- 固定 Node 22。
- 修复测试脚本，恢复 `npm run verify`。
- 增加前端 ErrorBoundary、全局 toast、离线横幅。
- 建立 CI 最小门禁。

**验收**：全新机器按 README 操作，可以一次完成安装、测试、构建与启动。

### Phase 1：主题与设计系统（2–4 天）

> 状态：token、基础组件、应用骨架、三张骨架页面已落地；Storybook、组件测试、检查器未做（见第 9 节）。

- 将本轮主题 token 落入 `tokens.css`。
- 建立 Button、Input、Select、Dialog、Sheet、Card、Toast、Table、Tabs 基础组件。
- 建立 Storybook 与组件测试。
- 完成应用骨架：主导航、项目侧栏、阶段导航、检查器、命令面板。

**验收**：8 个阶段页使用同一套组件与 token；不依赖旧截图复制样式。

### Phase 2：契约与数据层（2–3 天）

- Zod schema 收敛到 core。
- 生成 OpenAPI 与前端客户端。
- 用 React Hook Form 重构设置、任务书、分区与体块编辑。
- 修复本地 state 与服务端数据脱节。

**验收**：后端字段变更会导致前端类型或契约测试失败，而不是运行时才报错。

### Phase 3：核心设计工作流（5–8 天）

- 任务书、案例、辩论三个信息阶段。
- 分区 SVG 交互画布：拖动、缩放、对齐、撤销重做、键盘微调。
- 体块 3D 画布：旋转、剖切、点选、层高与退台。
- 版本对比与导出中心。

**验收**：一个真实项目可以从任务书走到可导出的体块，不需要直接改数据库。

### Phase 4：Agent 工作台（3–5 天）

- SSE 流式执行轨迹。
- 工具调用前预览与确认。
- 只读 / 写入模式显式区分。
- 会话持久化、取消、重试、错误恢复。

**验收**：长任务有进度、可取消；写操作有明确确认；每一步都能回到工具结果。

### Phase 5：桌面与发布（2–4 天）

- Electron 安全基线。
- 自动更新、签名、崩溃报告。
- 安装包冒烟测试。
- 数据迁移与备份恢复演练。

**验收**：用户升级不丢数据；旧库可迁移；安装包在 macOS / Windows 上可重复构建。

---

## 7. 明确不做的事

- 不引入 Next.js：本地优先、无 SSR 需求，增加部署复杂度没有收益。
- 不把几何计算搬到前端：core 的确定性是项目核心资产。
- 不早期引入微服务或消息队列：单用户本机应用，模块化单体更合适。
- 不用 AI 生成面积、层高、GFA、合规判断：继续由代码计算。
- 不在本轮实施后端、数据库、桌面端改造：本轮只交付主题原型与技术栈方案。

---

## 8. 下一步建议

先确认本轮主题方向，再进入 **Phase 0 + Phase 1**：

1. 修复 Node 与测试入口。
2. 将主题 token 和基础组件落入真实前端。
3. 用新主题重构项目列表、项目工作台、设置页三个骨架页面。
4. 再做分区与体块画布，避免在旧样式上继续堆页面。

---

## 9. 实施记录（2026-12-04，本轮真实工程落地）

本节记录哪些已经落进 `packages/web`，哪些仍是纸面方案。README 与代码为准，本节只做索引。

### 9.1 已落地（前端）

| 项 | 位置 | 状态 |
|---|---|---|
| 主题 token | `packages/web/src/styles.css`（`@theme` + `@layer base`） | 已生效 |
| 基础组件 | `components/Button.tsx`、`Card.tsx`、`Field.tsx`、`Callout.tsx`、`ErrorNote.tsx` | 已重写 |
| 应用骨架 | `components/Layout.tsx`、`AppRail.tsx`、`TopBar.tsx`、`StageNav.tsx`、`PageHead.tsx` | 已落地 |
| 项目列表页 | `views/ProjectsView.tsx`（索引页头 + 新建工具条 + 项目卡） | 已重构 |
| 项目工作台 | `views/ProjectView.tsx`（项目侧栏 + 移动端阶段选择器 + 阶段页头） | 已重构 |
| 设置 / Agent 页 | `views/SettingsView.tsx`、`views/AgentView.tsx`（接入页头） | 已接入 |
| 错误边界 | `components/ErrorBoundary.tsx` + `main.tsx` 包裹 `App` | 已落地 |
| 分区画布 | `components/ZoneCanvas.tsx`（前端按 zones 重画、拖动/缩放/磁吸/多选/整体拖动） | 已落地 |
| 分区编辑器 | `views/stages/ZoneEditor.tsx`（撤销、检查器、六向对齐、复制阵列、重叠检测、保存） | 已落地 |
| 3D 体块查看器 | `components/MassingViewer.tsx`（three.js 只读场景、相机预设、Raycaster 选中、WebGL 降级） | 已落地 |
| 导出主题 | `core/src/geometry/svg-theme.ts` + `?theme=linework`（分区 / 轴测 / 剖面） | 已落地 |
| 夹紧提示 | `core/src/geometry/adjustments.ts` + `PATCH` 返回 `adjustments`；前端 Callout | 已落地 |
| 体块 revision | `massings.revision` + `SCHEMA_VERSION=3` + 保存递增 | 已落地 |
| 前端测试底座 | `vitest.web.config.ts` + `packages/web/tests/setup.ts` + `test:web` | 已落地 |
| 测试入口 | `package.json` 删除失效 `test:legacy` / `test:new`，`test` = `vitest run` | 已修复 |
| Node 版本 | `.nvmrc` = 22 | 已固定 |

### 9.2 验证结果

- `npm run typecheck`：通过。
- `npx tsc -p packages/web --noEmit`：通过。
- `npm run lint:arch`：通过。
- `npm run knip`：通过。
- `npm run build -w @archai/web`：通过（`MassingViewer` 独立 chunk，约 564 kB / 140 kB gzip，构建提示可接受）。
- `npm test`：46 文件 / 322 项，321 项通过，1 项失败。
- 失败项：`tests/unit/facade-parity.test.ts` 的 `fin` 指纹（Windows 上 length 126962→126964、fnv1a 6ff477d1→801c6ad1）。同一提交在基线 worktree 上复现，属于跨平台浮点指纹差异，不是本轮改动引入；Mac 基线全绿。首片、面数、鳍数、参数均一致。
- `npm run test:web`：9 项全部通过。
- 真实页面走查（CDP，815×667 窄屏与 390×844 移动端）：分区多选/对齐/阵列/保存、3D 点选/HUD/改层数/夹紧提示/revision 递增，均按预期。
- 导出回读：`?theme=linework` 的分区/轴测/剖面色板已切到 Linework；不传参数时保持旧纸感字节。

### 9.3 已知未落地（按优先级）

1. **3D 体块还不能直接拖**：只读场景已落地；平面拖动、尺寸 gizmo、检查器写回仍按 `docs/2026-12-04-in-app-editing/EDITING-PLAN.md` 的 E2/E3 推进。
2. **没有 OpenAPI 契约源**：前端类型仍手写。
3. **没有统一 toast**：只有 Layout 内的 meta 错误条与 ErrorBoundary。
4. **Playwright / Storybook 未引入**：目前只有 jsdom 组件测试与 CDP 手工走查。
5. **Phase 0 的 CI 门禁未建**：只在本地跑通 verify。

### 9.4 下一轮建议顺序

1. 先补 3D 编辑态（平面拖动 + 尺寸 gizmo + 检查器），把「模型也能改」补成完整闭环。
2. 再补框选、等间距分布、旋转与版本 diff；这些会牵动 core 的矩形口径，单独评估。
3. 然后动 OpenAPI 与表单层，最后补 Playwright 冒烟与 CI 门禁。
