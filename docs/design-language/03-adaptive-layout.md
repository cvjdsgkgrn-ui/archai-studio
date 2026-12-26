# 自适应布局与区块标尺规范（M3 Adaptive · 版本 1）

> 2026-12-21 建立。参考 Google Material Design 3 Adaptive Layout（Layout Scaffold、Breakpoints、Canonical Layouts、Panes 与 Rulers），统一 `packages/web` 所有页面的宽度尺子、断点折行与区块语义。
> 视觉配色与纸面/暗色 HUD 语义继续以 `packages/web/src/styles.css` 为唯一真源；本文只约束**结构、尺子与分区层次**。

## 一、全局断点（Breakpoints）

与 M3 五档断点对齐，禁止页面各自混用 `md` / `lg` / `xl` 随意折行：

| 档位 | 宽度范围 | Tailwind 对应 | Pane 数量与导航形态 |
| --- | --- | --- | --- |
| Compact | `< 600px` | 默认 | 单 Pane；阶段切换走下拉选择器 |
| Medium | `600–839px` | `sm:` (`640px`) | 单 Pane；AppRail 保持紧凑轨道 |
| Expanded | `840–1199px` | `lg:` (`1024px`) | 双 Pane（阶段侧栏出现，主区保持清晰阅读/编辑宽度） |
| Large | `1200–1599px` | `xl:` (`1280px`) | 双/三 Pane（Supporting Pane 与主画布并排） |
| Extra-large | `1600px+` | `2xl:` (`1536px`) | 三 Pane 并排，主容器按标尺封顶，不无限拉伸 |

## 二、全局对齐标尺（Rulers）

所有数值沉淀在 `packages/web/src/styles.css` 的 `--layout-*` token 与 `AdaptiveLayout.tsx` 中，页面禁止再手写 `224px` / `232px` / `268px` / `286px` / `max-w-3xl` 等散落尺寸：

- **主导航轨（AppRail）**：`56px`（小屏）/ `72px`（`sm+`）
- **二级上下文侧栏（StageNav / 设置导航）**：统一 `240px`（`--layout-nav-w`）
- **右侧辅助检查器（Supporting Pane）**：统一 `300px`（`--layout-inspector-w`）
- **单栏内容尺（Single-Pane）**：`max-w-[960px]`（`--layout-single-max`），页头、内容区、底部阶段导航共用同一条左右对齐线
- **画布/双栏工作区尺（Supporting / Workspace）**：`max-w-[1360px]`（`--layout-wide-max`）
- **边距与间距**：外边距 `16px`（小屏）/ `24px`（`sm+`）；Pane 间距 `16px`（`gap-4`）；区块内边距 `16px`（`p-4`）

## 三、三种标准母版（Canonical Layouts）

1. **Single-Pane（`SinglePaneLayout`，`960px` 封顶）**
   - 适用：表单录入、文本阅读、线性推演（`任务书`、`风格`、`思维链`、`素材`）。
2. **Supporting Pane（`SupportingPaneLayout`，`minmax(0,1fr) + 300px`）**
   - 适用：主画布/预览 + 右侧属性检查器或参数面板（`场地`、`分区`、`体块`、`深化`）。
3. **List–Detail（列表 + 详情）**
   - 适用：会话列表 + 对话/工作台、分类列表 + 配置表单（`Agent`、`设置`、`案例`、`辩论`）。

## 四、区块角色语义（Pane Containment）

通过 `Pane` 的 `role` 属性拉开视觉权重，一眼区分「在哪操作」「在哪调参」「看什么结果」：

| `role` | 视觉容器 | 用途 |
| --- | --- | --- |
| `primary` | `bg-surface` + `border-line` + `shadow-card` + 顶部角色眉标 | 核心画布、主表单、主内容 |
| `supporting` | `bg-surface-2/80` + `border-line`（无重阴影） | 右侧属性检查器、清单、辅助参考 |
| `toolbar` | `bg-surface` + `border-line`（紧凑单行/换行条） | 生成、保存、筛选、状态提示等操作条 |
| `summary` | `bg-surface-2/70` + `border-line` | `MetricStrip` 等确定性数值汇总条 |

## 五、路线 A 交互引擎与迁移进度

已按「Figma / M3 Adaptive 受控工作台」落地以下非 CSS 运行时能力（`packages/web/src/lib/usePaneLayout.ts` + `AdaptiveLayout.tsx`）：

- **容器级断点（`ResizeObserver`）**：监听工作区真实宽度（`<920px` 自动收拢为堆叠+可开关检查器，避免侧栏挤压画布）。
- **可拖拽分隔条（Drag handle）**：支持指针拖拽调节检查器宽度（`240–480px`，默认 `300px`）、双击复原、方向键微调，并按页面 `storageKey` 持久化到 `localStorage`。
- **一键收放与快捷键**：`⌘\`（`Ctrl+\`）切换阶段侧栏，`⌘.`（`Ctrl+.`）切换右侧检查器。
- **强类型槽位契约（`StageWorkbench`）**：锁定 `toolbar → callout → primary + supporting → metrics → footer` 顺序与对齐线。

迁移进度：

- **第一批（已完成）**：`Layout` 标尺 token、`AdaptiveLayout` 原语、`StageNav`（`240px`）、`ProjectView`（按阶段母版对齐页头与底栏 + `⌘\` 收放）、`BriefStage`、`ZoningStage` + `ZoneEditor`。
- **第二批（已完成）**：`SiteStage`（可拖拽/可折叠场地检查器 + 顶栏工具条）、`MassingStage`（3D 主视图 + 可拖拽指标导出检查器）、`DeepenStage`（`StageWorkbench` 槽位 + 右侧判定历史面板）。
- **第三批（已完成）**：`CasesStage`、`DebateStage`、`StyleStage`、`ChainStage`、`AssetsStage` 全部收口到 `SinglePaneLayout`（`960px` 标尺 + 语义 `Pane`）；顶层视图 `ProjectsView`（`1360px` 宽标尺 + 工具条/模板辅助区）、`SettingsView`（`1360px` 宽标尺 + `240px` 侧栏 + `960px` 表单区）、`AgentView`（`1360px` 宽标尺 + `240px` 会话栏 + 可拖拽持久化 `SupportingPaneLayout` 附属阶段面板 `360–760px` / `⌘.` 快捷键）全部对齐完成。
