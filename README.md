# ArchAI Studio

本地运行的建筑方案工作台。把「读任务书 → 找案例 → 辩方向 → 排分区 → 立体块 → 校风格 → 回看推导 → 留素材」串成一条可回溯的流水线，AI 只在你按按钮的时候介入，其余计算全部是确定性的、可复现的。

- **零第三方依赖**：只用 Node 内置模块（`node:http` / `node:sqlite` / `node:test`），`git clone` 后 `npm start` 就能跑。
- **数据不出本机**：所有内容写进一份 SQLite 文件，默认只监听 `127.0.0.1`。
- **离线可用**：没有配 API Key 时，辩论、分类、备忘会给出明确标注「离线示例」的内容，流程不卡住。
- **两种用法**：装了 Node 就 `npm start`（浏览器打开）；不想碰终端就装桌面安装包（dmg / exe，内置服务）。

---

## 一、八个阶段

阶段定义只有一份（`server/src/stages.mjs`），前端导航和进度都从这里读，不会出现序号对不上的情况。

| # | 阶段 | 做什么 | 产出 |
|---|---|---|---|
| 1 | 任务书 | 写项目名、设计任务、基地尺寸/面积/临街面、红线；可上传图片/PDF/文档作附件 | 存库 + 附件按原始字节落盘 |
| 2 | 案例 | 贴链接抓取，或手动录入；自动提取正文与候选图 | 案例条目 + 图片（按图组归类） |
| 3 | 辩论 | 提一个想推进的方向，四个维度同时给支持与反对 | 多轮对话 + 收敛结论 + 置信度 |
| 4 | 分区 | 按基地条件生成功能分区，可拖动、可改尺寸 | 分区方案 + SVG（红线/网格/指北针/比例尺） |
| 5 | 体块 | 分区 → 米制体块，改层数层高 | 等距轴测 + OBJ + 参数化规则 + 指标统计 |
| 6 | 风格 | 六维语义打分，确认主调 | 分数 + 雷达图 + 倾向结论 |
| 7 | 思维链 | 回看整条推导，补笔记，导出 Markdown | 带时间戳的条目流 |
| 8 | 素材 | 登记要复用的模型、图纸、参考 | 素材清单 |

任意阶段都能调出**备忘录**抽屉（⌘↵ 记一条，⇧⌘↵ 让 AI 结合备忘回答），数据按项目隔离。

### 分区与体块的单位约定

体块导出 OBJ 时统一：

- 原点在基地**西南角**，`+x` 向东，`+z` 向北，`+y` 向上，单位**米**。
- 一组 `o site_boundary` + `l 1 2 3 4 1` 画出红线，每个体块 8 个顶点、6 个面（含底面），面法线朝外。
- `y=0` 就是 ±0.000；地下体块给 `baseElev` 负值，落在负 y，导入后量出来仍是真实标高。
- 两种导出：`/obj` 逐层出块（退台真实，面数 = 层数 × 6）、`/obj?mode=envelope` 整体包络（每块 8 点 6 面，丢退台）。
- SketchUp / Rhino / Blender 都能直接读，导入后量出来的尺寸就是真实尺寸。

---

## 安装包（不想开终端就走这条）

macOS 双击 `.dmg` 拖进 Applications；Windows 双击 `.exe` 安装。装完打开即用，不需要预先装 Node，数据落在系统用户目录，不写进应用包。

产物在 `deliverables/`（不进版本库）：

| 平台 | 文件 | 说明 |
|---|---|---|
| macOS arm64 | `ArchAI Studio-1.0.0-arm64.dmg` | 未签名，首次打开右键 → 打开 |
| Windows x64 | `ArchAI Studio Setup 1.0.0.exe` | 未签名，SmartScreen 弹窗点「仍要运行」 |

自己出包、改图标、接 CI 的细节见 [desktop/README.md](desktop/README.md)。

---

## 二、运行

要求 **Node ≥ 22**（需要内置 `node:sqlite`）。

```bash
npm start          # 启动，默认 http://127.0.0.1:4399
npm run dev        # 改动自动重启
npm test           # 161 项测试（单测 + HTTP 集成）
node tools/ui-walk.mjs  # 真实浏览器走查（需临时装 puppeteer，见脚本头注释）
node tools/rezoning.mjs --dry  # 旧分区重算（--dry 先看，--rollback 回退）
```

### 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `ARCHAI_HOST` | `127.0.0.1` | 改成 `0.0.0.0` 可局域网访问，启动时会打印警告 |
| `ARCHAI_PORT` | `4399` | 端口 |
| `ARCHAI_DATA_DIR` | `server/data` | 数据根目录（库、上传、缓存、备份都在里面） |
| `ARCHAI_DB` | `<data>/archai.sqlite` | 单独指定库文件 |
| `ARCHAI_SETTINGS` | `<data>/settings.json` | 单独指定设置文件 |
| `ARCHAI_JSON_LIMIT` | 2 MB | 普通 JSON 请求体上限 |
| `ARCHAI_UPLOAD_LIMIT` | 30 MB | 附件上传上限 |
| `ARCHAI_FETCH_TIMEOUT` | 12000 ms | 抓网页超时 |
| `ARCHAI_FETCH_MAX_BYTES` | 6 MB | 抓网页响应体上限 |
| `ARCHAI_IMAGE_MAX_BYTES` | 12 MB | 单张图片缓存上限 |

---

## 三、目录结构

```
archai-studio/
├─ server/src/
│  ├─ main.mjs          进程入口（端口占用提示、SIGINT/SIGTERM 优雅退出）
│  ├─ app.mjs           createApp()：API 分发 + 静态托管 + SPA 回退 + 统一错误 JSON
│  ├─ router.mjs        极简路由器（:param、GET/POST/PUT/PATCH/DELETE/HEAD）
│  ├─ routes.mjs        全部 /api/v1 路由声明
│  ├─ http.mjs          HttpError、安全头、sendJson/sendFile、readBody/readJson 与上限
│  ├─ config.mjs        配置与路径集中在这里，其他模块不各读环境变量
│  ├─ util.mjs          nowIso/round/extractJson/safeFileName/hashHex …
│  ├─ db.mjs            node:sqlite 连接、PRAGMA user_version 迁移、事务助手
│  ├─ ai.mjs            OpenAI 兼容调用、连接测试、本机网关、离线 mock
│  ├─ stages.mjs        八阶段定义（前后端共用）
│  ├─ security/net.mjs  SSRF 防护：内网段判定 + safeFetch（逐跳复验）
│  └─ services/
│     ├─ projects.mjs   项目 CRUD、概览（各阶段完成状态）
│     ├─ settings.mjs   设置读写；密钥与设置分开存
│     ├─ chain.mjs      思维链条目（追加/删除/导出 Markdown）
│     ├─ crawler.mjs    抓取 → 标题/正文/图片候选
│     ├─ presets.mjs    建站预设（ArchDaily / 谷德 的缩略图排除规则）
│     ├─ cases.mjs      案例 CRUD、分类入口、喂给 AI 的上下文
│     ├─ classifier.mjs 案例两维分类（外形 × 功能组织）
│     ├─ images.mjs     图片提取、指纹去重、自动打标、故事板、本地缓存
│     ├─ debate.mjs     四维正反推演 → 收敛
│     ├─ zoning.mjs     基地解析 → 递归二分切分 → 分区 + SVG + 分析
│     ├─ massing.mjs    分区 → 米制体块 → OBJ / 轴测 / 建造规则
│     ├─ levels.mjs     楼层标高与地下/半地下判定（埋深 ÷ 净高）
│     ├─ hints.mjs      日照影长与消防车道的几何提示（不下判定）
│     ├─ components.mjs 构件类型（mass/slab/wall/column）与类型参数映射
│     ├─ levelstore.mjs 标高实体与联动（改 Level 整层跟着动）
│     ├─ properties.mjs 属性集（Pset_* 命名，带单位）
│     ├─ services-ground.mjs 非机动车落位 / 人防估算 / 坡道提示
│     ├─ section.mjs 剖面（切线求交、自动选方向、悬空提示）
│     ├─ style.mjs      六维打分（维度只有一份来源）
│     ├─ assets.mjs     素材库
│     ├─ attachments.mjs 附件（原始字节上传、sha256、禁止 HTML/SVG）
│     └─ memoranda.mjs  备忘录 + 向 AI 提问
├─ client/
│  ├─ index.html        顶栏 + 阶段导航 + 视图容器 + 抽屉/通知/对话框
│  ├─ styles.css        硫酸纸 + 红铅笔设计系统，明暗双主题，含打印样式
│  └─ js/
│     ├─ app.mjs        路由、状态、顶栏同步
│     ├─ api.mjs        fetch 封装与下载地址
│     ├─ ui.mjs         DOM 助手、toast、确认框、格式化
│     ├─ nav.mjs        hash 路由 #/p/:id/:stage，记住每项目上次阶段
│     ├─ lib/iso.mjs    Canvas 等距渲染（旋转、缩放、点选拾取）
│     └─ views/         各阶段视图 + 备忘录 + 设置
├─ test/                node:test 单测与 HTTP 集成测试
└─ package.json
```

---

## 四、API

全部在 `/api/v1` 下，返回 JSON；出错时统一是 `{ "error": "..." }` 加对应状态码。

| 分组 | 端点 |
|---|---|
| 运行状态 | `GET /health`、`GET /meta`（阶段、风格维度、枚举） |
| 设置 | `GET /settings`、`PUT /settings`、`POST /settings/ai/test`、`GET /gateway/models` |
| 项目 | `GET/POST /projects`、`GET/PATCH/DELETE /projects/:id`、`GET /projects/:id/overview` |
| 思维链 | `GET/POST /projects/:id/chain`、`DELETE /chain/:id`、`GET /projects/:id/chain/export` |
| 案例 | `GET/POST /projects/:id/cases`、`POST /projects/:id/cases/fetch`、`GET/PATCH/DELETE /cases/:id`、`POST /cases/:id/classify`、`GET /cases/:id/images`、`GET /cases/:id/storyboard` |
| 图片 | `PATCH/DELETE /images/:id`、`GET /images/:id/file` |
| 辩论 | `GET/POST /projects/:id/debates`、`GET/DELETE /debates/:id` |
| 分区 | `GET/POST /projects/:id/zonings`、`GET/PATCH/DELETE /zonings/:id`、`POST /zonings/:id/duplicate`、`GET /zonings/:id/svg` |
| 体块 | `GET/POST /projects/:id/massings`、`GET/PATCH/DELETE /massings/:id`、`GET /massings/:id/obj`、`/axo`、`/rules` |
| 风格 | `GET/POST /projects/:id/styles`、`DELETE /styles/:id` |
| 素材 | `GET/POST /projects/:id/assets`、`PATCH/DELETE /assets/:id` |
| 附件 | `GET/POST /projects/:id/attachments`、`GET /attachments/:id/file`、`/text`、`DELETE /attachments/:id` |
| 成果包 | `GET /projects/:id/package`（zip：图纸 + 模型 + 风格 + 思维链 + 指标 + 清单） |
| 备忘 | `GET/POST /projects/:id/memoranda`、`POST /projects/:id/memoranda/ask`、`PATCH/DELETE /memoranda/:id` |

附件上传走原始字节（`POST .../attachments?name=xxx.pdf`，body 直接是文件内容），不经 base64，省内存也省体积。

---

## 五、数据与备份

```
server/data/
├─ archai.sqlite        主库（WAL 模式）
├─ settings.json        非敏感设置（0600）
├─ secrets.json         API Key（0600，接口只回 hasKey，从不回显明文）
├─ uploads/             任务书附件
├─ cache/images/        抓取来的图片本地副本
└─ backups/             迁移前的自动备份
```

- **库结构版本化**：用 `PRAGMA user_version` 标记。升级到 v2 时会先 `wal_checkpoint(TRUNCATE)`，把旧库整份备份到 `backups/`，再建新表、补列、把旧 `thought_chains.entry` 里的 JSON 数组搬进独立的 `chain_entries` 表——旧数据不丢。
- **密钥与设置分开**：`settings.json` 里只留 `baseUrl` 这类信息，Key 单独进 `secrets.json`。设置接口收到 `"apiKey": "***"` 视为「保持原值」，所以点「测试连接」不会再把你填的 Key 覆盖成星号；传 `null` 或 `""` 才是清除。
- **备份**：直接拷 `server/data/` 整个目录即可（库是 WAL 模式，停机后再拷最稳）。

---

## 六、安全边界

默认按「本机小工具」设计，边界写清楚：

- **只监听 `127.0.0.1`**。要开给局域网得显式设 `ARCHAI_HOST=0.0.0.0`，且启动日志会警告。没有开放 CORS：不打算给别的站点跨域调用。
- **抓取有 SSRF 防护**（`security/net.mjs`）：先解析域名，拦截回环、内网、链路本地、`localhost`/`.local`/`.internal`，拒绝带账号密码的 URL 和非 http(s) 协议；重定向手动跟随，每一跳都重新校验；有超时和响应体上限，边读边计数。
- **请求体有上限**：JSON 2 MB、附件 30 MB，超限返回 413 并关闭连接，不会把内存吃穿。
- **固定响应头**：`Content-Security-Policy: default-src 'self'`（含 `object-src 'none'`、`base-uri 'none'`）、`X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy: same-origin`。
- **静态文件限定在 `client/` 内**：路径解析后校验前缀，`../` 出不去。
- **附件拒绝 HTML/SVG**：这两类可以在浏览器里执行脚本。判断同时看 `Content-Type` **和文件后缀**——只看前者的话，声明成 `application/octet-stream` 就能绕过去，而下载接口是按后缀推 MIME 的。
- **非图片一律强制下载**：只有图片、PDF、纯文本允许内联渲染，其他类型在 `sendFile` 里被改成 `Content-Disposition: attachment`，并且不暴露服务器真实路径。
- **图片去重按案例内**：同一张图在不同项目里各自入库，不会被上一项目「占掉」。

---

## 七、AI 接入

设置页可以选三种来源，实时生效，不用重启：

1. **离线**（默认）：不联网，辩论/分类/备忘返回标注「离线示例」的内容，结构完整但不是真分析。
2. **OpenAI 兼容接口**：填 `baseUrl` + `apiKey` + `model`，DeepSeek、OpenAI、本地 Ollama 都是这个协议。`POST /settings/ai/test` 会先试 `/models`，不通再发一次最小对话，两种都失败才报错。
3. **本机免费模型网关**：装了 `dsh-our-free-model` 插件后，本机 `127.0.0.1:8326` 会起一个 OpenAI 兼容网关。设置页可一键拉模型清单。网关 Key 只从 `~/.dsh/openai-gateway/api-key` 读取，仅在进程内使用，不回显、不落盘、不外发。

> 免费网关上的模型多是推理型，`max_tokens` 已按模型自动放大，并兼容 `content` 为空、只有 reasoning 摘要的返回。

---

## 八、已知局限（如实）

- **图片自动分组的准确度有限**：靠 URL / alt / 图片前后正文三档加权初判（强特征词加倍），命中词写进依据；平手或无线索进「未归类」，不硬猜。人工改组后标「人」并留改判记录。没有视觉模型就不装作认得——决策见 `docs/research/2026-11-16-vision-decision.md`。
- **PDF 与 docx 只解析文字型**：文字型 PDF 抽内容流、docx 抽 `word/document.xml` 的 `<w:t>`，正文都可插入任务书；扫描件/图片/老 `.doc` 仍需 OCR 或另存（当前零依赖做不到，会明确报状态）。
- **分区算法是确定性启发式**：按基地比例、面积、临街面做递归二分切分，保证铺满且不重叠，但它不懂建筑规范，间距、消防、日照都要你自己判断。AI 只在「功能构成」上给建议，几何仍然由算法算，所以同样的输入永远出同样的图。
- **体块是灰盒**：只有体量，没有开洞、没有结构；层高可以逐层不同（OBJ 每层一条线环，轴测与前端按累计标高画楼板线）。它存在的意义是让尺寸和关系可以被验证，以及导进建模软件继续做。
- **单用户、无鉴权**：没有账号体系，不要暴露到公网。

---

## 九、测试

```bash
npm test
```

161 项，覆盖：

| 文件 | 项数 | 内容 |
|---|---|---|
| `test/api.test.mjs` | 31 | 健康检查、安全头、项目 CRUD、分区、OBJ 坐标、`***` 不覆盖密钥、413、抓本机被拦、附件、备忘、思维链导出、级联删除、404 |
| `test/zoning.test.mjs` | 14 | 尺寸/面积/临街面解析、面积优先级、铺满不重叠、入口朝街、面积预算接入、竖向分析、旧数据兼容、SVG 内容与转义 |
| `test/massing.test.mjs` | 16 | 体块只来自可建分区、位置不重合、OBJ 顶点为米制且在基地内、六面八点闭合、面积口径、逐层高度、退台两口径、竖向说明、异常输入夹紧 |
| `test/crawler.test.mjs` | 8 | 实体解码、正文抽取、og:title、图片绝对化与去重、首页/文章页识别 |
| `test/pdftext.test.mjs` | 5 | 文字型 PDF 抽正文、十六进制/ToUnicode、中文空格归一、docx 抽段落、无文字/加密状态 |
| `test/package.test.mjs` | 3 | 成果包 zip 结构/CRC、齐全时含全部件、缺件点名 |
| `test/constraints.test.mjs` | 6 | 退线解析/归一化、可建范围、覆盖率冲突、分区扣退线 |
| `test/levels.test.mjs` | 5 | 室外地坪取侧、1/2 与 1/3 阈值、−1.5 m 判半地下、逐层累计 |
| `test/hints.test.mjs` | 5 | 冬至影长系数、日照提示、消防车道空隙、留给人清单 |
| `test/components.test.mjs` | 5 | 构件类型注册表、block 无损映射、参数夹紧与默认值、类型汇总 |
| `test/levelstore.test.mjs` | 6 | Level 命名/合并/挂载、改标高整层联动、旧数据兼容、夹紧与去重 |
| `test/properties.test.mjs` | 5 | Pset 命名与单位、Level 引用、缺失不编造、地下面积提示、摘要 |
| `test/services-ground.test.mjs` | 6 | 非机动车配建换算、人防区间、落位不足时说明、坡道提示 |
| `test/images.test.mjs` | 5 | 图片初判带依据、上下文进归类、强特征加权、人工改判留痕、复看统计 |
| `test/security.test.mjs` | 8 | 内网号段拦截（IPv4/IPv6）、协议与账号密码拒绝、公网放行 |
| `test/stages.test.mjs` | 4 | 八阶段完成口径：辩论需收敛结论，分区/体块/风格需实质内容 |
| `test/section.test.mjs` | 8 | 切线求交、缝上只算一块、自动选方向、地面台阶、悬空提示、空切不崩 |
| `test/rezoning.test.mjs` | 3 | 旧分区重算：试运行不改库、能回退、重算后铺满无重叠 |
| `test/startup.test.mjs` | 3 | 数据库损坏与目录不可写给「人话 + 怎么修」；health 返回真实数据目录 |
| `test/style.test.mjs` | 2 | 风格证据：每个命中维度带来源与原文片段；无文本依据时中性 |
| `test/area-budget.test.mjs` | 11 | 面积预算原型：任务书预填、300 座区间、含地下硬约束、车库/设备估算、铺满不重叠、确定性 |

`test/api.test.mjs` 会在临时目录起一个真实 HTTP 服务（`ARCHAI_DATA_DIR` 指向 `/tmp`），跑完即删，不碰你的 `server/data`。

### 真实浏览器走查（可选）

单测盖不到渲染层。要验「点得到」，装个临时 puppeteer 跑走查脚本（**不进项目依赖**）：

```bash
cd /tmp && PUPPETEER_CACHE_DIR=/tmp/pptr-cache npm i puppeteer
cd /path/to/archai-studio
PUPPETEER_CACHE_DIR=/tmp/pptr-cache \
PUPPETEER_PATH=/tmp/node_modules/puppeteer/lib/esm/puppeteer/puppeteer.js \
node tools/ui-walk.mjs
```

它会起临时服务、用 headless Chromium 走完八阶段 + 项目列表 + 设置页 + 成果包下载，收集控制台错误与失败请求，有问题退出码非 0。**没装 puppeteer 不影响 `npm test`。**