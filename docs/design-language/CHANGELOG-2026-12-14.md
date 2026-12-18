# 2026-12-14 · 统一设计语言 + 阶段顺序修订（沉淀记录）

## 一、做了什么

### 1. 合成样张 `demo-minimal/11-master.html`
HUD 壳（08）× 霓虹数据统计（06）× 终端思维链（05）。1440×900，直接打开。

### 2. 统一设计语言 v1：`docs/design-language/00-design-language.md`
- 三层结构、色板 token、字号字重、三个组件的精确规格（.hud / .stat / .term）
- 接「豆包派活终端」的读法：一条思维链条目 = 一个可复跑的命令 + 一个可审的判定

### 3. 阶段顺序修订：场地 = 第 1 阶段，任务书 = 第 2 阶段

| 旧 | 新 | 说明 |
|---|---|---|
| 设计工具 → 场地（无序号） | 1 场地 | 升为第 1 阶段 |
| 1 任务书 | 2 任务书 | 顺延 |
| 2–9 | 3–10 | 全部 +1 |

实现（豆包派活终端，g13–g24）：

| 任务 | 改动 | 判定 |
|---|---|---|
| g13 | `packages/core/src/stages.ts` 加 site 为第 1 阶段，其余 +1 | REGRESSION（预期，被测） |
| g14 | `packages/api/.../project.repository.ts` stageDone 加 site + counts 加 sites_with_boundary | STILL_FAILING（预期） |
| g15 | `packages/core/src/schemas/project.ts` ProjectCountsSchema + computeStageDone 加 site | STILL_FAILING |
| g16 | `tests/unit/stages-nine.test.ts` 改 10 阶段断言 | STILL_FAILING |
| g17 | `tests/unit/schemas.test.ts` 改 10 阶段 + 补 sites_with_boundary | STILL_FAILING |
| g18 | `tests/api/project-repository.test.ts` 加 site 断言 | **PASS**（489 tests） |
| g19 | `packages/web/src/lib/design-tools.ts` DESIGN_TOOLS 清空 | PASS |
| g20 | `packages/web/src/components/StageNav.tsx` 删「设计工具」区块 | PASS |
| g21 | `packages/web/src/views/ProjectView.tsx` STAGE_VIEWS 加 site，删 toolDef 分支 | PASS |
| g22 | `packages/web/src/components/StageNav.test.tsx` 9 → 10 | PASS |
| g23 | `packages/web/src/views/ProjectView.test.tsx` site 断言 + site 视图测试 | PASS |
| g24 | `packages/web/src/components/MassingViewer.tsx` 键盘 1/2/3 切视角 + 重置按钮 | PASS |
| g25 | `packages/web/src/views/stages/SiteStage.tsx` 导出 SVG 按钮（前端 Blob 下载） | PASS |
| g26 | `packages/web/src/views/stages/ZoningStage.tsx` 分区汇总行（共 N 区 · 合计 X m² · 最大 …） | PASS |

### 4. 2D/3D 画图界面
- MassingViewer：数字键 1 轴测 / 2 顶视 / 3 南立面，右上角加「重置」按钮（g24）。
- 场地升为第 1 阶段后，面板回到「设计流程」第一位（g13–g23）。

## 二、验证

- `npm run typecheck` 通过
- `npm test` Test Files 75 passed, Tests **489** passed（基线 488 → 489，g18 新增一条）
- `npm run test:web` Test Files 13 passed, Tests **49** passed（基线 48 → 49，g23 新增一条）
- 真实页面（Playwright，1440×900）: `#/p/3/brief` 左侧导航 1 场地 → 2 任务书 → … → 10 深化，进度 9 / 10；`#/p/3/site` 渲染 STAGE 01 · SITE；
  截图：`demo-minimal/shots/app-after-reorder.png`、`app-after-reorder-site.png`

## 三、未验证 / 风险
- MassingViewer 的 1/2/3 键盘只在没有 three.js 的测试环境验证过 typecheck；未做浏览器手测（three.js 视图）。
- README 已按 10 阶段更新；docs/ 里还有旧文提到「八阶段」，未全部清扫。
- demo-minimal/ 与 docs/design-language/ 是未进 git 的本地文件（未 commit）。

## 四、下一步（候选）
- 把设计语言 v1 落到 app 主题（暗色 HUD skin 的 token 对照）
- 场地导出 SVG（S2 缺项）
- 续接 10 个 demo 里其他风格（01 Swiss / 04 Ma 等）做「可选皮肤」
## 五、文档补齐（续）
- g25/g26 PASS 后：`npm test` 489、`npm run test:web` 49；141/1440 页面手验：场地「导出 SVG」按钮在，分区汇总「共 4 区 · 合计 4800 m² · 最大 主体功能 2424 m²」在。
- 注：期间另一个会话在跑 tarot 的 14 个 t01–t14 任务；我的 daemon 遇 BUSY 后停了一次（STOP），等 tarot 队列排空再恢复，g25/g26 才跑起来。

## 六、文档补齐原文
- `docs/adr/0014-site-as-stage-one.md`（新）: 阶段顺序修订的 ADR；`docs/adr/README.md` 加一行。
- `README.md`：阶段表改为十个阶段（场地第 1、任务书第 2），删掉「设计工具」旧描述。
- `docs/design-language/README.md` 索引。
## 七、第二轮（23:27–00:27）

| 任务 | 改动 | 判定 |
|---|---|---|
| g27 | `SiteStage.tsx` 属性面板加「顶点坐标」details 列表（P1 (x, y)…） | PASS |
| g28 | `MassingViewer.tsx` 选中 HUD 加「体积 xxx m³」 | PASS |
| g29 | `SiteStage.tsx` 内洞最小编辑入口：加内洞（4×4 居中）/ 清洞 + holes 进 dirty 与 save | PASS* |

\* g29 的 doubao 跑了 23 分钟没退（实际 diff 已完成，41 行）；手动 kill 子进程后 run_task 继续判 PASS。

期间另一会话又跑了 tarot 的 h 系列（7 张）→ 我的 daemon 再次 STOP 等排空后重启（g27 起）。
本轮后 `npm test` 489、`test:web` 49 均绿；浏览器手验：顶点坐标 details 可见；加内洞 → 内洞 1 且「未保存」出现 → 清洞恢复。

截图：`app-after-vertex-list.png`, `app-after-holes.png`, `app-after-holes-add.png`
| g30 | `SiteStage.tsx` 出图范围按钮「以当前边界为图框」/「恢复自动外扩」 | PASS |
| g31 | `MassingStage.tsx` BlockEditor 加「占地」「楼面」两列 | PASS |
| g32 | `ZoningStage.tsx` 读 useSite 加「第 1 阶段 场地：4800 ㎡ · 4 个顶点」提示行（+ test mock 1 行） | PASS |
| g33 | `MassingStage.tsx` 同款「第 1 阶段 场地：4800 ㎡ · 4 个顶点」提示行（useSite） | PASS |
| g34 | `ZoningStage.tsx` 场地面积与分区基地面积一致性提示（一致 / 不一致） | PASS |
| g35 | `MassingStage.tsx` 同款场地↔体块基地面积一致性提示（与体块基地面积一致） | PASS |
## 八、2026-12-15 · CUA 全流程演示视频
- 新建虚拟项目「梧桐里 · 社区图书馆」(p/4)：CUA 在 Chrome 窗口里点击/输入/拖点，走完 场地→任务书→分区→体块→风格→思维链→深化→素材。
- 产出：`demo-video/walkthrough.mp4`（46.2s, 1600×1000, 30fps）。
- `demo-video/` 下有 raw 截图 / slides / compose.py / cards.py / list.txt。
## 2026-12-15 · 宣传片 v2
- 配色改为软件 Linework 纸面主题（#f2efe6 底 / #1c1b18 墨字），去掉全部合成音效（用户反馈合成音效令人心慌），出静音版。
- 文件：demo-video/promo/ArchAI-Studio-宣传片.mp4（39.9s / 1600×1000 / 30fps）。
## 九、2026-12-15 凌晨 · 场地边界可视化（g37–g38）
- g37 `ZoneCanvas.tsx`：新增可选 prop `siteBoundary`（米制 Y 向上），≥3 点以 warning 色虚线叠加在分区平面上，不参与交互。
- g38 `ZoningStage.tsx`：把 `site.data.boundary` 接进只读 ZoneCanvas。
- 验证：typecheck RC=0、test:web 49、浏览器分区页可见。截图 `demo-minimal/shots/app-after-boundary-wired.png`。
- g39 `MassingViewer.tsx`：3D 场景底面加场地边界虚线 LineLoop（LineDashedMaterial 0x8a6a2f，y=0.04 世界 Z 轴映射）。
- g40 `MassingStage.tsx`：把 site.data.boundary 接进 MassingViewer。
- 验证：typecheck TC=0、test:web 49、浏览器体块页正常渲染（场地提示/一致性均在）。
## 十、2026-12-15 03:00 · 场地内洞可视化（g41–g44）
- g41 `ZoneCanvas.tsx`：新增可选 prop `siteHoles`，每洞以细虚线（dasharray 0.9 0.7, warning 色）叠加。
- g42 `ZoningStage.tsx`：把 site.data.holes 接进分区画布。
- g43 `MassingViewer.tsx`：3D 场景加 siteHoles LineLoop（y=0.045 避 Z-fighting，dashSize 0.5）。
- g44 `MassingStage.tsx`：把 site.data.holes 接进体块视图。
- 端到端验收：CUA 在场地页真点「加内洞」（内洞 0→1）→ 保存 → 分区页 DOM 检查 holeCount=8/boundCount=4（虚线已渲染）。截图标号见 demo-minimal/shots。
## 十一、2026-12-15 03:10 · 逐分区越界精确判定（g45）
- g45 `ZoningStage.tsx`：从 @archai/core 引 pointInSite，新增 zonesOutsidePoly——分区矩形四角（画布 y 向下 → 世界 Y 向上换算）逐点判定是否在场地边界（含洞）内。与外接框提示互补。
- 验证：typecheck TC=0、test:web 49；浏览器梧桐里分区页无误报（polyOk/boxOk/areaOk 全 true）；node 反例验证（矩形场地：内区 true / 外区 false）。
## 十二、2026-12-15 03:20 · 深化页场地上下文（g47）
- g47 `DeepenStage.tsx`：useSite 加「第 1 阶段 场地：1350 ㎡ · 4 个顶点」提示行（与分区/体块页对称），读不到就不渲染。
- 验证：typecheck TC=0、test:web 49；浏览器深化页 siteHint/deepenTable 均 true。截图 app-after-deepen-hint.png。
## 十三、2026-12-15 03:25 · 场地边长显示（g48）
- g48 `SiteStage.tsx`：顶点坐标列表每行追加「· 边长 X m」（首尾闭合取下一顶点，Math.hypot + 已有 num()）。
- 验证：typecheck TC=0、test:web 49；浏览器梧桐里 45×30 场地显示 边长 45 / 边长 30。截图 app-after-edge-lengths.png。
## 十四、2026-12-15 03:30 · 分区尺寸标注（g49）
- g49 `ZoneCanvas.tsx`：showLabel 分区下方加第三行「宽×深 m」（整数米，fontSize 1.15，opacity 0.42），与 label/面积成三行。
- 验证：typecheck TC=0、test:web 49；浏览器分区页 dimCount=9，样例「13×5 m」「32×5 m」。截图 app-after-zone-dims.png。
## 十五、2026-12-15 03:36 · 场地画布轴刻度（g50）
- g50 `SiteCanvas.tsx`：新增 axisTicks（2×step 周期取整数值），X 轴读数贴视口底缘、Y 轴读数贴左缘（屏幕空间绘制，不随缩放变化，读数=世界米制坐标）。
- 验证：typecheck TC=0、test:web 49；浏览器场地页 tickCount=15（0/10/20/30…）。截图 app-after-axis-labels.png。
## 十六、2026-12-15 03:42 · 分区画布轴刻度（g51）
- g51 `ZoneCanvas.tsx`：网格之后加 X/Y 轴刻度读数（verticals/horizontals 每 2 根取一根，按 viewBox 比例反算米值，fontSize 1.1 faint 色）。
- 验证：typecheck TC=0、test:web 49；浏览器分区页 tickCount=7（X 5/15/25/35 + Y 5/15/25）。截图 app-after-zone-axis.png。
## 十七、2026-12-15 03:52 · 体块选中 HUD 基点与顶标高（g52）
- g52 `MassingViewer.tsx`：选中体块 HUD 第二行下方加「基点 (ox, oy) m · 顶 {baseElev+blockHeight} m」（米制 Y 向上西南角原点）。
- 验证：typecheck TC=0、test:web 49；playwright page.mouse 真实点击 3D 体块 → HUD 出现「基点 (19.1, 0) m · 顶 3.6 m」。截图 app-after-hud-position.png。
## 十八、2026-12-15 03:56 · 场地导出 SVG 图面要素（g53）
- g53 `SiteStage.tsx`：exportSvg 补齐 4 项——10m 网格（flip 组内）、内洞细线、左下角 20m 比例尺（含文字）、右上角指北针 N（随 northAngle 旋转）。文字不进 flip 组、按 screenY 单独定位。
- 验证：typecheck RC=0、test:web 49；node 复跑组装逻辑 → len 1361 / grid 13 线 / scale bar / north N / hole / xml ok 全 true。
## 十九、2026-12-15 04:00 · 分区导出 SVG 验证（免派活）
- 抽查前端 fileUrl.zoningSvg → 后端 /api/v1/zonings/:id/svg：返回含 16 条 <line> + 31 个 <text>，已有标题、红线范围、面积预算说明、网格/指北针/比例尺要素。
- 结论：分区 SVG 图面要素已齐，无需像场地那样补；buildSvg 未含 site 边界叠加，若要加需动 core 与存储格式（新 ADR 级别的中项，暂缓）。
## 二十、2026-12-15 04:02 · g53 真实下载验证（补验）
- playwright 捕获「导出 SVG」真实下载并落盘 /tmp/g53-export-check.svg：len 1370、polygon 3（边界+洞位+网格组）、line 13、比例尺 20 m true、指北针 N true。
- 场地当前无洞（每轮默认 0），带洞场景由 node 复算验证过（g53 当时已验）。g53 功能闭环。
## 二十一、2026-12-15 04:06 · 体块编辑表越界标记（g54）
- g54 `MassingStage.tsx`：BlockEditor 接收 site prop，每行「体块」列 label 后对越界块显示 ⚠（与 g46 同口径：四角 pointInSite 含洞）。
- 验证：typecheck RC=0、test:web 49；浏览器梧桐里编辑层数表 7 行、0 标记（正例无误报）。
## 二十二、2026-12-15 04:11 · 分区卡片越界徽标（g55）
- g55 `ZoningStage.tsx`：Cards map 内每版分区算 outCount（zoneRect + pointInSite 四角，与 g45 同口径），>0 时标题旁显示「⚠ N 越界」。
- 验证：typecheck RC=0、test:web 49；浏览器梧桐里无徽标（正例无误报）。
## 二十三、2026-12-15 04:17 · 选中顶点边长实时反馈（g56）
- g56 `SiteStage.tsx`：选中顶点 X/Y 输入下方加「← 边长 / → 边长」两行（与前后顶点距离，num() 格式化）。
- 验证：typecheck RC=0、test:web 49；playwright 点左下角顶点 → 「← 边长 30 m / → 边长 45 m」（梧桐里 45×30 场地吻合）。
## 二十四、2026-12-15 04:22 · 分区编辑器实时占地（g57）
- g57 `ZoneEditor.tsx`：占地行改用 liveArea（rect.w×rect.h 实时），楼层面积 gross 同步改 liveArea×层数；不再等保存回填 zone.area。
- 验证：typecheck RC=0、test:web 49；浏览器把阅览厅宽 13.3→26.6，占地 154→307 ㎡（≈2 倍，实时）。
## 二十五、2026-12-15 04:27 · 内洞尺寸摘要（g58）
- g58 `SiteStage.tsx`：属性面板「内洞 N」下加逐洞摘要（N 点 + W×H m，由洞环顶点包围盒算出）。
- 验证：typecheck RC=0、test:web 49；浏览器梧桐里显示「洞1 · 4 点 · 4×4 m」（此前 CUA 加的洞仍在）。
## 二十六、2026-12-15 04:33 · 思维链记录复制（g59）
- g59 `ChainStage.tsx`：每条记录加「复制」按钮（title+body 拼文本写剪贴板，clipboard 不可用时静默失败）。
- 验证：typecheck RC=0、test:web 49；浏览器思维链页 6 条记录 / 6 个复制按钮一一对应。
## 二十七、2026-12-15 04:36 · 宣传片导出格式文案修正
- 宣传片 12-export slide 原写「OBJ · DXF · IFC4 · 3DM」，实际产品不支持 3DM（README/代码均无）——改为「OBJ · DXF · IFC4 · SVG」，与产品口径一致。
- 重渲 demo-video/promo/ArchAI-Studio-宣传片.mp4；抽帧验证 33s=导得出去/OBJ·DXF·IFC4·SVG 单帧、36s=片尾卡，转场帧为正常瞬态非 bug。
## 二十八、2026-12-15 04:42 · SiteCanvas 硬编码色改 token（g60）
- g60 `SiteCanvas.tsx`：顶点 handle / 指北针 / 比例尺 / 轴刻度 的 13 处硬编码色（#1c1b18 #faf8f2 #667085 #111827）全部换成 var(--color-ink/surface/faint)。
- 验证：typecheck RC=0、test:web 49；浏览器 computed style 确认 stroke=rgb(28,27,24) ink、fill=rgb(250,248,242) surface、文字 faint 灰。至此 web 源码再无硬编码墨色（grep 仅 SiteCanvas 曾有过）。
## 二十九、2026-12-15 04:46 · 分区画布色板 token 化（g61）
- g61 `ZoneCanvas.tsx` + `styles.css`：5 组分区类型色（fill/line）改为 var(--zone-*-fill/line)，画布白底 → var(--color-canvas)，越界红框 #e11d48 → var(--color-warning)。@theme 追加 5 组 --zone-* 变量（值沿用原冷调）。
- 验证：typecheck RC=0、test:web 49；浏览器分区画布 computed style：底色 canvas 米黄、plaza/circulation/volume 色板全部命中 token。
## 三十、2026-12-15 04:52 · 杂色组件 token 化（g62）
- g62：TopBar（离线文字 #92400e→text-warning）、StageNav（进度底 #eef2f6→bg-neutral-200）、ErrorNote（离线/错误 边框+文字 → border-warning-soft/text-warning 与 border-danger-soft/text-danger）、Layout（meta 错误 → border-danger-soft/text-danger）。4 文件各 1 处。
- 验证：typecheck RC=0、test:web 49；浏览器离线徽标 computed color = rgb(138,106,47)=warning token。至此 Tailwind 任意值颜色清完。
## 三十一、2026-12-15 04:57 · SiteCanvas 功能色 token 化（g63）
- g63 `SiteCanvas.tsx` + `styles.css`：新增 --color-grid(#e8edf4) 与 --color-cali(#d97706) token；网格/校准/出图范围/洞轮廓全部换 var()，洞 fill 用 --color-surface。
- 验证：typecheck RC=0、test:web 49；浏览器 computed style：网格 rgb(232,237,244)、洞/出图范围 rgb(154,149,138) faint、边界 ink。至此 web 源码硬编码色清零（仅剩测试文件里）。
## 三十二、2026-12-15 05:05 · 导出 SVG 换色对齐暖纸面（g64）
- g64 `packages/core/src/geometry/svg-theme.ts`：LINE_WORK 换色表的 linework 右列从旧冷灰（#0f172a/#334155/#64748b/#e11d48/#e2e8f0/#94a3b8）对齐前端暖纸面 token（ink/neutral-700/muted/danger/line/faint）；分区色与背景纸保留。
- 过程发现：tests/unit/svg-theme.test.ts 断言旧 #334155 → 同步更新为 #524e46（Ponytail 评审记录走完 git 闸门）。
- 验证：README 489 passed + TC=0 + web 49；端到端 curl 分区 SVG?theme=linework：旧冷灰色 0 处、新暖纸面 token 39 处。
## 三十三、2026-12-15 05:15 · 体块层高可编辑（g65）
- g65 `MassingStage.tsx`：BlockEditor 加 heights state（块id→层高），层高列从只读文本改 number input（与层数同款）；changed/save 把层高差异并入，总高列实时 = 层数×层高。README「改层数、层高」宣传兑现。
- 验证：typecheck RC=0、test:web 49；浏览器 fill 层高 3.6→4 后保存按钮变 enabled、总高实时 4；PATCH API floorH=4.0 → 200，还原 3.6 → 200。
## 三十四、2026-12-15 05:23 · 3D 逐层退台可视化（g66）
- g66 `MassingViewer.tsx`：楼层轮廓线改用 core 的 footprintOf（每层 insets 实质内缩 + ox/oy 偏移），退台在 3D 里真实呈现（原来所有层画一样大）。
- 验证：typecheck TC=0、test:web 49；API 注入 3 层退台后浏览器截图确认主块顶部阶梯退台、最高 10.8m、修订 10；还原后数据恢复 layers:1/insets 全 0。截图 demo-minimal/shots/app-after-setback-3d.png。
## 三十五、2026-12-15 05:29 · 退台编辑面板（g67）
- g67 `MassingStage.tsx`：BlockEditor 顶部加「退台（米，每层统一）」面板——n/s/e/w 四输入 + 应用/清除，对所有块全层写 insets（直接 PATCH）；补 Inset/BlockWithInsets 类型。
- 验证：typecheck TC=0、test:web 49；浏览器面板填 N=2 → 应用 → DB p1 insets=[{n:2,s:0,e:0,w:0}]，已还原。README「改…逐层退台」UI 兑现。
## 三十六、2026-12-15 05:34 · 风格评估复制（g68）
- g68 `StyleStage.tsx`：风格卡片加「复制」按钮（倾向/dims 分数/深化建议 拼文本写剪贴板，hits 取前 3；剪贴板不可用静默）。
- 验证：typecheck TC=0、test:web 49；浏览器风格页按钮序列「复制 | 删除」（在删除前）。
## 三十七、2026-12-15 05:37 · 宣传片恢复 3DM（修正上一轮误改）
- 上轮（二十七节）疑 .3dm 无支持，宣传片改为 SVG。复查发现 README 132 行与 bridge/archai_bridge/export.py:273-275 都是真实 .3dm 实现（rhino3dm、可选 Python bridge、archai_export MCP 工具）——当时只搜了大写 3DM 产生假阴性。
- 本轮：compose_promo.py 恢复「OBJ · DXF · IFC4 · 3DM」；顺带发现系统 python3 无 PIL，改用营造法原项目的自定义 pylib（PYTHONPATH 注入）重渲染；抽帧确认 3DM 显示。
- 教训：核实能力时大小写与路径都要覆盖（3DM vs .3dm），读 README 全表再下结论。
## 三十八、2026-12-15 05:40 · 辩论记录复制（g69）
- g69 `DebateStage.tsx`：辩论卡片加「复制」按钮（方向/各维度支持+反对/结论 拼文本写剪贴板，与 g59/g68 同款交互）。
- 验证：typecheck TC=0、test:web 49；浏览器项目 3 三条辩论记录各带「复制 | 删除」。
## 三十九、2026-12-15 05:46 · 深化作业单复制（g70）
- g70 `DeepenStage.tsx`：下载作业单旁加「复制作业单」按钮（fetch markdown → clipboard，静默失败）。
- 验证：typecheck TC=0、test:web 49；浏览器深化页 下载/复制 两按钮并列。
## 四十、2026-12-15 05:55 · 成果包导出入口（g71）
- g71 `DeepenStage.tsx`：深化页下载作业单区加「导出成果包（zip）」按钮——GET /api/v1/projects/:id/package，blob 下载（复用 download()），响应头 X-Package-Missing 解析出缺件并展示为黄色提示。
- 验证：typecheck TC=0、test:web 49；curl API 返回 65KB zip（file 确认 zip 类型）+ 缺件头「底图（先在第 1 步导入总平面）」+ 15 个文件清单头；浏览器按钮「导出成果包（zip）」渲染。
## 四十一、2026-12-15 06:00 · 3D 退台实体化（g72）
- g72 `MassingViewer.tsx`：体块 mesh 从整块直筒改为逐层小 box 叠（每层 footprintOf 实际轮廓 + 层高），每层带边缘线；选中框同步改逐层台阶形（clearSelection 释放几何）。修复 g66 遗留的「线是台阶、实体直筒」不一致。
- 验证：typecheck TC=0、test:web 49；注入 3 层退台后截图确认实体台阶（app-after-tiered-mesh-3d.png），还原数据。
## 四十二、2026-12-15 06:03 · README 宣传核验（第三批）
- 核验并全部兑现：图层显隐（前端只载可见图层几何）、体块修订号递增、越界字段后端夹紧 + 前端「后端夹紧了 N 处」Callout、场地适配视图按钮、判定历史 20 条上限（写时裁剪+读时 LIMIT）、任务书变更留链（500 字截断）、成果包 zip（上一篇已验证 15 文件+缺件头）。
- 产出：g52–g72 共 21 张任务全 PASS 合并，HEAD a28ece5；测试 489 全绿；done 报告 228 份。
## 四十三、2026-12-15 06:12 · N4 暗色 HUD 主题落地（g73+g74+接线修复）
- g73 `styles.css`：html[data-theme='dark'] 全套暗色 token 覆盖（深空黑底/面板/青粉 accent/反转 neutral 色阶/暗蓝分区色板/发光阴影），@theme 浅色真源不动。
- g74 `main.tsx`：applyTheme(theme) + bootstrap 启动先拉 /settings 应用主题；dark/light/auto（matchMedia 实时跟随系统）。
- 接线修复：g74 原 fetch('/settings') 打在 SPA index.html（200 HTML）上被静默 catch——改为 /api/v1/settings 后生效。
- 验证：typecheck TC=0、test:web 49；设置切 dark → 重建启动后 data-theme='dark'、body bg rgb(5,8,12) 深空黑、文字 rgb(232,241,255)；场地页全站换肤截图 app-dark-hud-site.png（暗蓝网格/青色轴/白边界/选态青色）。已还原 light。
## 四十四、2026-12-15 06:18 · 3D 场景跟随主题（g75）
- g75 `MassingViewer.tsx`：scene.background 与网格色改用 cssVar() 读 --color-canvas/--color-grid（three 不吃 CSS 变量，建场景时取值转 Color，带 fallback）。修复暗色下 3D 视口发白的问题。
- 验证：typecheck TC=0、test:web 49；暗色下体块页截图 app-dark-hud-massing.png——3D 场景深色、体积色可读。已还原 light。
## 四十五、2026-12-15 06:23 · 整库备份 UI 入口（g76）
- g76 `SettingsView.tsx`：运行状态卡加「备份整库（zip）」下载链接（/api/v1/backup + download），并提示不含 API Key。此前备份只有 API 没有 UI 入口。
- 验证：typecheck TC=0、test:web 49；backup API 实测 329KB zip；浏览器按钮渲染（href+download 属性）。
## 四十六、2026-12-15 06:27 · 暗色全站 QA（分区页）
- 暗色下分区页走查：深空底/青色按钮与进度/粉紫选中区/分区画布暗底青边框 + 青色选区、指北针可读、分区标签文字可读。2D/3D 全站暗色一致，N4 收尾。截图 app-dark-hud-zoning.png。
## 四十七、2026-12-15 06:33 · 项目重命名/归档（g77）
- g77 `ProjectsView.tsx`：项目卡加「重命名」（行内 Input+回车提交，useUpdateProject patch name）与「归档/取消归档」（patch archived，已归档卡 opacity 弱化）。填补「含已归档」筛选只有 API 无 UI 的缺口。
- 验证：typecheck TC=0、test:web 49；浏览器全闭环——归档（API archived=true）→ 重命名（新名生效旧名消失）→ 取消归档 → 删除，无残留。
## 四十八、2026-12-15 06:38 · 体块表退台列（g78）
- g78 `MassingStage.tsx`：BlockEditor 表格加「退台」列（InsetCell 显示首层 N/S/E/W 收进；逐层不同时 title 提示「显示首层收进」）。配合 g67 整版退台面板，退台在表格可见。
- 验证：typecheck TC=0、test:web 49；注入 N2 E0.5 后表格显示「N2 S0 E0.5 W0」，已还原。
## 四十九、2026-12-15 06:43 · 案例复制（g79）
- g79 `CasesStage.tsx`：案例卡加「复制」按钮（标题/来源/分类/配图数/正文 拼文本，与 g59/g68/g69 同款交互），放重新分类前。
- 验证：typecheck TC=0、test:web 49；项目 3 案例页 8 条记录：8 复制 / 8 删除 一一对应。
## 五十、2026-12-15 06:49 · 思维链导出 Markdown（g80）
- g80 `ChainStage.tsx`：「全部记录」卡加「导出 Markdown」——项目名标题 + 每条二级标题/正文/本地时间，blob 下载 chain-<id>.md（README「导出 Markdown」宣传兑现为独立按钮）。
- 验证：typecheck TC=0、test:web 49；浏览器按钮 found + 下载捕获 chain-3.md。
## 五十一、2026-12-15 07:00 · 备忘录抽屉（g81）
- g81 新建 `MemoDrawer.tsx`（405 行）+ `Layout.tsx` 接线：项目页右下角抽屉，⌘/Ctrl+↵ 记一条、⇧⌘↵ 问 AI（POST memoranda/ask，离线模式标注）；按项目隔离，列表可删。READEME「任意阶段备忘录抽屉」宣传兑现（此前后端有 API 无前端 UI）。
- 验证：typecheck TC=0、test:web 49；浏览器 Meta+Enter 开抽屉 + Ctrl+Enter 提交「g81 测试备忘」→ API saved=true → 清理无残留。
## 五十二、2026-12-15 07:01 · 备忘录抽屉暗色走查
- 暗色下抽屉走查：textarea 背景深空黑 rgb(5,8,12)、文字亮白 rgb(232,241,255)、边框暗蓝描边——符合 HUD 规范。N4 暗色全组件覆盖再确认。
## 五十三、2026-12-15 07:07 · 3D 体积材质 token 化（g82+修复）
- g82 `MassingViewer.tsx` + `styles.css`：VOLUME/SUPPORT/EDGE/退台/楼层线/选中 六处硬编码色 → cssVar 读 --mass-* token（深浅两套：浅色原观感，暗色青体积/粉支撑/亮青棱线/亮黄退台/青选中）。
- 修复：暗色 token 原写 rgba()，Vite 压成 8 位 hex（#39f0ff80）而 three Color 只取后 6 位 → 体积误显示黄绿。改为 6 位纯 hex 后暗色 3D = 青+粉。
- 验证：typecheck RC=0、test:web 49；构建重开暗色截图 app-dark-hud-massing-cyan.png——青色体积+粉紫支撑，HUD 一致。已还原 light。
## 五十四、2026-12-15 07:12 · 体块 HUD 完整验证
- 选中体块 HUD 逐字段核验：占地 25.9×25.5 m · 1 层 · 总高 3.6 m · 体积 2,378 m³ · 基点 (19.1, 0) m · 顶 3.6 m——README「点体块能读占地、层数、总高」完整兑现。
- 另确认：多灰盒各自独立 3D 视口，无「当前选中」歧义；生成链路无阻塞。本轮为验证轮，无代码任务。
## 五十五、2026-12-15 07:16 · 素材路径复制（g83）
- g83 `AssetsStage.tsx`：素材行有 a.path 时加「复制」按钮（clipboard 写路径，方便粘进建模软件）。
- 验证：typecheck RC=0、test:web 49；登记测试素材后复制按钮出现 + 路径显示，清理无残留。
- merge 备注：主仓有手动修复提交（3c680dd）后 agent 分支分叉 → 改用 --no-ff merge 而非 ff-only（两边不同文件无冲突）；agent worktree 曾因错误 rebase 参数进 detached HEAD，已 `git checkout agent/agent-ops` 复位。
## 五十六、2026-12-15 07:22 · 思维链类型筛选（g84）
- g84 `ChainStage.tsx`：「全部记录」卡加按类型筛选下拉（全部/任务书/案例/辩论/分区/体块/风格/素材/笔记，本地过滤不改后端查询/导出范围），note 显示 筛选数/总数。
- 验证：typecheck RC=0、test:web 49；项目 3（17 条链）选某类 → 4 条，还原「全部」恢复。
## 五十七、2026-12-15 07:28 · 底图图层重命名（g85）
- g85 `SiteStage.tsx`：图层列表行加「改名」——行内 input（回车/失焦提交 updateLayer，Esc 经 renameCancelled 取消），改名后随「保存场地」落库。多底图工作流可区分图层名。
- 验证：typecheck RC=0、test:web 49；注入 raster 测试图层 → 改名按钮出现 → 改名「总平面底图」→ 保存后 API 确认 → 清理。
## 五十八、2026-12-15 07:31 · 浅色全站走查（g83-g85 后回归检查）
- 分区页编辑器打开正常（保存分区在位）；深化页三入口（复制作业单/导出成果包/下载作业单）全在；项目索引改名/归档按钮在位。连续三张 UI 改动后无回归。
## 五十九、2026-12-15 09:37 · Agent 执行轨迹复制（g86）
- g86 `AgentView.tsx`：结果卡加「复制轨迹」按钮——回复 + 每步工具调用（轮次/tool/成功失败/args/result，单条截 300 字），与全站复制交互一致。
- 验证：typecheck RC=0、test:web 49；浏览器 Agent 页路由 #/agent/4 正常；离线模式派活返回「离线模式不发网络请求 HTTP 503」——结果卡（复制按钮只在有 result 时渲染）在离线模式下不可达，该项未做端到端验证（需真实模型）。
## 六十、2026-12-15 09:42 · 逐层独立退台编辑（g87）
- g87 `MassingStage.tsx`：BlockEditor 每行加「逐层」按钮——打开该块逐层面板（第 1..N 层每层 n/s/e/w 四个 number input，值来自 b.insets），「应用」直接 PATCH 该块 insets 数组，「取消」关闭；提示「逐层设置只改这个块；整版退台面板仍会覆盖全部层」。
- 验证：typecheck RC=0、test:web 49；浏览器注入 3 层 → 面板标题「逐层退台 — 阅览厅（3 层）」→ 逐层填 0/0、1.5/0.5、3/0/1/1 → 应用 → API insets 完全一致；3D 截图 app-per-layer-setback.png 显示逐级内缩台阶；数据已还原 layers:1。
