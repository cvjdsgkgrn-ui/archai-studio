# ArchAI Studio

**本地运行的建筑方案工作台。** 读任务书 → 排分区 → 立体块 → 导出建模，每一步都留下可回看的推导，而不是一个说不清怎么来的方案。

![ArchAI Studio](docs/screenshots/00-cover.png)

|                    |                                                                                                    |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| **算法自己写**     | 面积、分区、体块、导出全部是自己写的确定性代码，被 896 项测试锁住；框架用 NestJS / React / Drizzle |
| **数据不出本机**   | 全部内容进一份 SQLite，默认只监听 `127.0.0.1`                                                      |
| **数字不由 AI 编** | 面积、层高、体块、构件全部确定性计算。模型只做判断和措辞，不产出一个数字                           |
| **两种用法**       | 装了 Node 就 `npm start`；不想碰终端就装桌面版（Tauri v2 dmg / exe，内置服务 + OTA 热更新）        |

---

## 装

不用装 Node 的话，直接下载安装包：

| 平台                      | 文件                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| macOS Apple 芯片（M1–M4） | [`ArchAI Studio-1.3.0-arm64.dmg`](https://archaistudio.cn/downloads/ArchAI%20Studio-1.3.0-arm64.dmg)（或见 [GitHub Release v1.3.0](https://github.com/cvjdsgkgrn-ui/archai-studio/releases/tag/v1.3.0)） |
| Windows x64（绝大多数）   | [`ArchAI Studio Setup 1.3.0-x64.exe`](https://archaistudio.cn/downloads/ArchAI%20Studio%20Setup%201.3.0-x64.exe)             |
| Windows ARM64（骁龙设备） | [`ArchAI Studio Setup 1.3.0-arm64.exe`](https://archaistudio.cn/downloads/ArchAI%20Studio%20Setup%201.3.0-arm64.exe)         |
| macOS Intel（2020 年以前）| [1.1.2 的 x64 dmg](https://archaistudio.cn/downloads/ArchAI%20Studio-1.1.2-x64.dmg)（1.2.0 起仅出 Apple 芯片 dmg）           |

1.3.0 底座支持应用内 OTA 热更新（线上当前热更包：`v1.3.6`），日常修复无需重新下载安装包。v1.3.3–v1.3.6 陆续上线有机分区与生物形态体块、3D 立面外观与半透明剖切、螺旋楼梯/飘窗墙/木格栅玻璃幕墙、极简融合工作台重构（悬浮顶栏胶囊 + 底部五空间模式坞 + 可收起方案资料抽屉 + 2D 平面/立面/3D 剖切实时联动小窗），以及十阶段按需分片（主入口减重 81%）+ 悬停预热、空间双向联动总线与 Agent 焦点感知、全楼层/立面剖面合图 DXF、设置页细部完善与 Windows Worker / SketchUp 2022 闭环加固。

包都未签名：macOS 首次打开要**右键 → 打开**；Windows 会弹 SmartScreen，点「更多信息 → 仍要运行」。

**先对架构再下**：macOS 看「关于本机 → 芯片」（Apple M 系列下 arm64 那个，Intel 下上面第三行）；Windows 看 `设置 → 系统 → 系统信息 → 系统类型`。macOS 装错架构会提示「无法打开」；Windows 装错不会报错、只是双击没反应——这时去「设置 → 应用」卸掉换一个包。

本机构建产物在 `docs/downloads/`（不进仓库）。出包脚本已按架构命名（`-arm64` / `-x64`）：漏写 `--x64` 会在 Apple Silicon 上得到 arm64 包，装得上但双击无反应——详见 `desktop/README.md`。

装完双击即用，数据落在系统用户目录，不写进应用包。

从源码跑：

```bash
npm start     # http://127.0.0.1:4399（Node ≥ 22）
npm run dev   # 改动自动重启
npm test      # 583 项（Node 侧，94 个文件）+ npm run test:web 313 项（57 个文件）
```

---

## 界面

### 项目：一条项目就是一条完整的推导链

![项目索引](docs/screenshots/01-projects.png)

### 任务书：先把条件写清楚

基地尺寸、面积、临街面、红线、竖向高差。这些是后面每一步的依据，缺了哪项，后面就会在别处暴露成错误。

![任务书](docs/screenshots/02-brief.png)

### 场地：项目级模型，不是一张受限画板

第 1 阶段「场地」是项目级无限画布。场地存的是米制世界坐标：不规则边界、内洞、出图范围、指北针，分区 / 体块 / 结构以后共用这一份 `Site`，不再每层各画一个矩形。

拖空白平移、滚轮缩放、拖蓝点改边界、双击边线插点；选中顶点可在右栏输入精确 X/Y。世界 **Y 轴向上**，原点由项目自己定义。虚线是出图范围：没显式保存过就按边界自动外扩 10 m，拖点时跟着走；保存后写入 `sites` 表并递增 revision。面积、周长和默认图框都由 `@archai/core` 的纯函数算，后端落库口径为准。

底图已支持 PNG / JPG / WebP / DXF / SVG / PDF：栅格图按图层显示/隐藏、锁定、改透明度，解锁后可点两个已知点配准（比例 + 可选方位角）；PDF 支持多页切换渲染；DXF / SVG 先读单位、图层与实体，再按图层显隐，指北针也能直接改北向角。DXF 在服务端解析，完整几何存独立 gzip 资产（`site_layer_assets`），`sites.layers` 只留 `assetId`、校验和与图层级包围盒；前端只加载当前可见图层的几何，切到隐藏图层不会拉整份 DXF。地形卡片已支持高程点拾取、CSV 导入与 DXF 等高线提取并统计标高范围/最大高差/估算平均坡度，另有地图选址取景与周边 3D 语境体量。

![场地底图与 DXF](docs/screenshots/17-site-dxf.png)

![场地资产按需加载](docs/screenshots/21-site-asset.png)

![场地底图与配准](docs/screenshots/16-site-basemap.png)

### 分区：先定结构，再谈造型

按真实尺寸排布，拖得动、改得了尺寸，支持多选整体拖动、六向对齐与复制阵列，导出 SVG 继续在 CAD / Illustrator 里画。铺满、不重叠、入口朝街，都是算法保证的。

![分区](docs/screenshots/03-zoning.png)

### 体块：从平面抬起立体，量得出来

分区抬成米制体块，改层数、层高、逐层退台。体块页是可旋转、可缩放的 3D 场景，点体块能读占地、层数、总高，也能切轴测 / 顶视 / 南立面；右边是基底面积、估算建筑面积、容积率、最高点——**这些数字都在 OBJ 里量得出来**，不是画上去的。保存会递增修订号，越界字段会被后端夹紧并明确提示。

![体块](docs/screenshots/04-massing.png)

OBJ 的约定：原点在基地西南角，`+x` 向东、`+z` 向北、`+y` 向上，单位米。导入 SketchUp / Rhino / Blender 后量出来的尺寸就是真实尺寸。

### Agent：一句话派活，轨迹可见

顶栏点 **Agent**，说一句「把这个项目的分区和体块排一下，报一下数字」。模型自己决定调哪个工具，每一步都显示出来——第几轮、调了什么、成没成。

![Agent](docs/screenshots/05-agent.png)

**关键区别：模型不产生任何数字。** 面积、层高、体块、构件全部来自工作台的确定性代码；工具不给你数，它就得说没给。

### 风格：用分数确认主调，不是贴标签

六维语义打分，每个得分都能点开看依据（来自任务书、基地、案例的原文片段）。分数只表示文本倾向，不表示最终造型。

![风格](docs/screenshots/06-style.png)

---

## 十个阶段

阶段定义只有一份（`packages/core/src/stages.ts`），前端导航、后端 `/meta` 与进度判定都从这里读，不会出现序号对不上的情况。

| #   | 阶段   | 做什么                                                                      | 产出                                      |
| --- | ------ | --------------------------------------------------------------------------- | ----------------------------------------- |
| 1   | 场地   | 项目级无限画布：不规则边界、内洞、出图范围与指北针（分区/体块/结构共用）   | 场地边界 + 出图范围 + 底图图层             |
| 2   | 任务书 | 项目名、设计任务、基地尺寸/面积/临街面、红线；可上传图片 / PDF / 文档作附件 | 存库 + 附件按原始字节落盘                 |
| 3   | 案例   | 贴链接抓取，或手动录入；自动提取正文与候选图                                | 案例条目 + 图片（按图组归类）             |
| 4   | 辩论   | 提一个想推进的方向，四个维度同时给支持与反对                                | 多轮对话 + 收敛结论 + 置信度              |
| 5   | 分区   | 按基地条件生成功能分区，可拖动、可改尺寸                                    | 分区方案 + SVG（红线/网格/指北针/比例尺） |
| 6   | 体块   | 分区 → 米制体块，改层数层高与退台                                           | 等距轴测 + OBJ + 参数化规则 + 指标统计    |
| 7   | 风格   | 六维语义打分，确认主调                                                      | 分数 + 雷达图 + 倾向结论 + 每条依据       |
| 8   | 思维链 | 回看整条推导，补笔记，导出 Markdown                                         | 带时间戳的条目流                          |
| 9   | 素材   | 登记要复用的模型、图纸、参考                                                | 素材清单                                  |
| 10  | 深化   | GB/T 50104 2D/3D 平面建模工作台（墙/门窗/柱/梁/楼梯/楼板洞）+ 深化指令与回校 | deepen.json + deepen.md + DXF/SVG/GLB/OBJ/PNG + 回校 |

任意阶段都能调出**备忘录**抽屉（⌘↵ 记一条，⇧⌘↵ 让 AI 结合备忘回答），数据按项目隔离。

2026-12-14 起：**场地升为第 1 阶段**（原「设计工具 → 场地」入口删除），任务书为第 2 阶段。场地是分区 / 体块 / 结构共用的边界、图框、底图与地形容器。

---

## 深化出口：把体块交给建模软件

体块页上就有点：**DXF（CAD）** 和 **IFC（BIM）**。装完就能用，不需要 Python。

| 格式                   | 怎么来的               | 带什么语义                 | 谁读得懂                  |
| ---------------------- | ---------------------- | -------------------------- | ------------------------- |
| **OBJ**（逐层 / 包络） | `massing.mjs`          | 米制坐标、楼层线           | SketchUp、Rhino、Blender  |
| **DXF** R2000 / 3DFACE | `services/dxf.mjs`     | 三图层：MASS / SLAB / SITE | AutoCAD、中望、浩辰       |
| **IFC4** 子集          | `services/ifc.mjs`     | 楼层 + `Pset_Archai`       | Revit、ArchiCAD、BricsCAD |
| **.3dm**               | `bridge/` + `rhino3dm` | `UserString`               | Rhino（可选，要 Python）  |

单位一律毫米（DXF）或米（IFC/OBJ），Z 轴向上，原点在基地西南角 —— **导进任何软件量出来的尺寸都和界面里显示的一致**。

实测（街角小剧场，4 体块）：DXF 35 个 3DFACE、ezdxf audit 0 错；IFC 5 个楼板全部建出几何、楼层标高 3.6 / 7.2 / 10.8 / 14.4 对得上、属性集能读回 `componentId`。同一份输入导出两次字节完全一致（GUID 确定性，重导不产生重复构件）。

`.3dm` 那条要 Python，是可选增强：

```bash
python3.14 -m venv .venv
.venv/bin/pip install -r bridge/requirements.txt
PYTHONPATH=bridge .venv/bin/python bridge/selfcheck.py 3
```

主仓 `package.json` **一个依赖都没加**。

---

## 参数化表皮

体块页下半部分。给体块套一层表皮，**三种手法，参数都可调**。

| 风格                  | 做什么                           | 参数重点                                           |
| --------------------- | -------------------------------- | -------------------------------------------------- |
| **竖向鳍片** `fin`    | 一面墙排竖向鳍片，外挑按波形变化 | `wdir` 波纹方向、`sp` 间距、`dmax` 最大外挑        |
| **挑檐** `eave`       | 墙垂直，只在顶部挑出一圈檐并反翘 | `eaveZ` 檐口起始高度、`eaveOut` 挑出量、`lip` 反翘 |
| **横向百叶** `louver` | 横向分带，适合遮阳               | `sp` 带高、`dmax` 出挑                             |

### 一条关键设计：波纹用世界坐标

```
wave = 0.5 + 0.5 · sin(2π·s/lw + 2π·z/lz)
s = x·cos(wdir) + y·sin(wdir)      ← 世界坐标，不是局部坐标
```

`s` 用**世界坐标**投影，所以每一栋的波纹方向天然一致，从远处看像整片场地被一层布罩住。各算各的局部坐标会变成一堆方向乱掉的刺 —— 这是 2026-11-27 那轮 Grasshopper 实验里第一版最失败的地方。

同一套参数永远出同一套面片（确定性）。表皮是**派生视图**，不改体块。

### 导出

- **表皮 OBJ**：面片，米制，与体块 OBJ 同一套坐标，叠在一起就是「体块 + 表皮」
- **表皮预览**：轴测 SVG，按面法向做明暗，能看出波纹与天际线

实测（4 体块）：`fin` 1306 面、`eave` 1552 面、`louver` 调密后 2496 面；生成耗时 1–2 ms。

---

## Agent 怎么做到的

`packages/core/src/agent/tools.ts` 里定义了 **30 个分级确定性工具**（`read` / `compute` / `write-data` 三档，`forbidden` 面在代码里显式排除，不提供入口）：覆盖项目与场地读取、任务书/案例/辩论/风格、多策略分区与约束检查、体块与形体/阴影/剖面、深化指令与回校、备忘录与思维链。

工具清单以 `packages/core/src/agent/tools.ts` 的 `AGENT_TOOLS` 为唯一真源。

循环上限 6 轮：模型返回 `{"tool":"...","args":{...}}` → 服务端执行 → 结果回灌 → 再问一次。工具失败就把错误原文回给模型，不许换参数硬试。

方法包是 [PR0M3N4DE / architectural-concept-design](https://github.com/Jowitt13/PR0M3N4DE)（MIT），装着 59 篇参考。Agent 遇到「证据怎么标、方案怎么比、场地怎么记」这类问题时去读它，而不是凭印象答。**只借推理框架，不执行它自带的 Python 脚本。**

证据分五档，只有前两档能当事实说：

| 档位       | 含义     |
| ---------- | -------- |
| `PROVIDED` | 人给的   |
| `VERIFIED` | 核实过   |
| `INFERRED` | 推出来的 |
| `ASSUMED`  | 假设     |
| `PROPOSED` | 提议     |

---

## 运行配置

| 变量              | 默认                   | 说明                                          |
| ----------------- | ---------------------- | --------------------------------------------- |
| `ARCHAI_HOST`     | `127.0.0.1`            | 改成 `0.0.0.0` 可局域网访问，启动时会打印警告 |
| `ARCHAI_PORT`     | `4399`                 | 端口                                          |
| `ARCHAI_DATA_DIR` | `server/data`          | 数据根目录（库、上传、缓存、备份都在里面）    |
| `ARCHAI_DB`       | `<data>/archai.sqlite` | 单独指定库文件                                |
| `ARCHAI_SETTINGS` | `<data>/settings.json` | 单独指定设置文件                              |

AI 有四种来源：

1. **离线模式**（默认）：所有生成用本地占位内容，明确标注「离线示例」，流程不卡住。
2. **OpenAI 兼容接口**：填 `baseUrl` + `apiKey` + `model`，DeepSeek、OpenAI、本地 Ollama 都是这个协议。
3. **本机免费模型网关**：装了 `dsh-our-free-model` 插件后，本机 `127.0.0.1:8326` 会起一个 OpenAI 兼容网关，设置页可一键拉模型清单。网关 Key 只从 `~/.dsh/openai-gateway/api-key` 读取，仅在进程内使用，不回显、不落盘。
4. **在线账号**（1.1.2 起，**服务暂未开放**）：邮箱注册登录，点按钮就能用 AI，不用自己申请 Key。
   接口地址固定为官方地址，用户改不了 —— 改了等于绕开计费。
   当前 `api.archaistudio.cn` 还没解析，设置页会显示「暂未开放」并引导你填自己的 Key，不会让你填完才说连不上。

密钥与设置分开存：`settings.json` 只留 `baseUrl`、`model` 这类信息，Key 单独进 `secrets.json`（0600）。设置接口收到 `"apiKey": "***"` 视为「保持原值」，传 `null` 或 `""` 才是清除。

---

## 它刻意不做的事

- **不判规范**：退线、间距、日照、消防车道只做几何提示并写明依据版本，不下判定。合规要专业审批。
- **不造没有输入的几何**：没有墙板柱的输入，就不凭空生成墙板柱；深化只到 `mass` + `slab`。
- **不猜缺失的数据**：没有勘测尺寸就说明缺失，不留一个看起来合理的数。
- **不替你拍板**：可以比较、推荐、说明代价，最终选哪个方向由人定。
- **不假装 AI 全能**：离线就是离线，标出来；模型没给数字就说没给。

---

## 应用内更新

设置页「关于」下面有「检查更新」。点一下，它会去 GitHub Release 和自建下载页查最新版本，有新版本就给出两个平台的下载链接和更新说明。

**只检查，不自动装。** 下载与替换由你点，装不装由你定。装新版本不会动你的数据目录。

两个源都连不上时会明确说「查不到」，不会假装已是最新 —— 国内访问 GitHub 不稳，自建站是主力源。

## 技术栈

| 层       | 用什么                                                              |
| -------- | ------------------------------------------------------------------- |
| 后端     | NestJS 11 + Fastify，Drizzle ORM + better-sqlite3，Zod 契约          |
| 前端     | React 19 + Vite，TanStack Query                                      |
| 业务算法 | 全部自己写、无外部求解器：分区 / 体块 / 剖面 / 导出 / 回校 / 容差    |
| 桌面     | Tauri v2 桌面壳为主（内置 Node Sidecar + OTA 热更新），Electron 壳并存 |
| 桥接     | Python 3.12+ / `bridge/`，独立环境，不进主包依赖                    |

core 14,932 行、api 17,622 行、web 52,273 行（不含测试），94 个 Node 测试文件（583 项）、57 个 web 测试文件（313 项）。

---

## 测试

```bash
npm test          # Node 侧：583 项，94 个文件
npm run test:web  # web 侧：313 项，57 个文件
```

覆盖：HTTP 接口与安全头、**本机访问边界（DNS 重绑定 / 跨站写入）**、项目 CRUD、分区算法（铺满不重叠、入口朝街、面积预算）、体块与 OBJ 坐标、逐层高度与退台、剖面求交、构件与属性集、Level 实体、面积预算、案例抓取、PDF/docx 抽正文、图片归类、成果包 zip、**整库备份与密钥不外泄**、阶段完成口径、SSRF 拦截、启动错误提示、**旧版拒开新库**、Agent 工具表与工具调用解析、风格建议不许存模型结构化输出。

`tests/setup.ts` 会给每个测试文件一个临时数据目录（`ARCHAI_DATA_DIR` 指向 `/tmp`），跑完即删，不碰你的 `data/`。

### 深化指令校验

交给建模软件的 `archai-deepen/1` 指令可以先过一遍 schema。通过时输出键序稳定的规范化 JSON，失败时把 zod 错误打到 stderr 并退出 1（需要 Node ≥ 22.18：脚本直接 import `.ts` 源码，不开类型剥离就无法加载 schema）：

```bash
npm run deepen:export -- path/to/project.deepen.json          # 校验并输出规范化 JSON
npm run deepen:export -- path/to/project.deepen.json --check  # 只校验，stdout 为空
```

### 真实浏览器走查（可选）

单测盖不到渲染层。要验「点得到」，装个临时 puppeteer 跑走查脚本（**不进项目依赖**）：

```bash
cd /tmp && PUPPETEER_CACHE_DIR=/tmp/pptr-cache npm i puppeteer
cd /path/to/archai-studio
PUPPETEER_CACHE_DIR=/tmp/pptr-cache \
PUPPETEER_PATH=/tmp/node_modules/puppeteer/lib/esm/puppeteer/puppeteer.js \
node tools/ui-walk.mjs
```

它会起临时服务、用 headless Chromium 走完全部阶段 + Agent + 项目列表 + 设置页，收集控制台错误与失败请求，有问题退出码非 0。**没装 puppeteer 不影响 `npm test`。**

---

## 文档

- [docs/deepen-flow.md](docs/deepen-flow.md)：深化链路（体块 → `archai-deepen/1` → SketchUp Pro 2022 → 回校）已打通闭环及当前边界。
- [docs/deepen-pilot-report.md](docs/deepen-pilot-report.md)：Windows headless Worker 与 SketchUp Pro 2022 GUI 端到端实测报告（耗时、`.skp` 大小、6 项判据、三态恢复与 `:8765` 防火墙说明）。
- [docs/backcheck-api.md](docs/backcheck-api.md)：`POST /backcheck` 的请求与响应契约，判定全部在 `@archai/core`。
- [docs/tolerance.md](docs/tolerance.md)：回校容差口径（`±0` 与「取整后为 0」的区分在这里定义）。
- [docs/db-schema.md](docs/db-schema.md)：12 张表、124 列、6 索引、12 外键，与 `schema.ts` 逐列对齐。
- [docs/lora/](docs/lora/)：LoRA 数据集准备、caption 规则、训练参数、开训 runbook。

---

## 已知边界

- **单用户、无鉴权**：没有账号体系，不要暴露到公网。
- **分区是确定性启发式**：按基地比例、面积、临街面递归二分切分，保证铺满不重叠，但它不懂建筑规范。同样的输入永远出同样的图。
- **体块是灰盒**：只有体量，没有开洞、没有结构。它的意义是让尺寸和关系可验证，以及导进建模软件继续做。
- **PDF 与 docx 只解析文字型**：扫描件 / 图片 / 老 `.doc` 需要 OCR 或另存。
- **安装包未签名**：没有 Apple Developer ID 与 Windows 代码签名证书。
- **Windows 拼写与 UI 未逐项人工验收**：只验到服务起来、首页与接口可访问。

---

## 许可

MIT。设计文档、ADR 与截图同样在 MIT 下发布。

内置的方法包 [architectural-concept-design](https://github.com/Jowitt13/PR0M3N4DE) 遵循其原仓库的 Apache-2.0 许可。