# ADR

本目录记录不可轻易推翻的架构决定。新增一条时，文件名 `NNNN-短标题.md`，正文包含：

- **状态**：提议 / 已接受 / 已废弃
- **背景**：当时面对的问题
- **决定**：选了什么，为什么
- **后果**：代价与限制

已接受的决定摘录（完整理由见各 ADR 或 `README.md`）：

- 八阶段定义只有一份来源（`server/src/stages.mjs`）
- 后端分层：`main` → `app` → `router` → `routes` → `services`
- 数据只进一份 SQLite，密钥与设置分开存
- 体块 OBJ 坐标：原点西南角、+x 东、+z 北、+y 上、单位米
- 体块按分区边界，6% 出图间距不计入建筑面积（ADR-0001）
- 退线进分区几何；间距、日照、消防车道留给人（ADR-0002）
- 日照与消防车道做几何提示、不下判定；防火间距仍留给人（ADR-0003）
- 构件类型只有 mass / slab / wall / column 四个，现有体块默认映射 mass（ADR-0004）
- 标高是独立实体，构件用 levelId 引用；存 massings.levels 而非 rules（ADR-0005）
- 属性集用 IFC 习惯的 Pset_* 命名，缺失字段不编造（ADR-0006）
- 非机动车占开放空间不占基底；人防只估不画；坡道只提示（ADR-0007）
- 退台：GFA 按各层累加；OBJ 逐层与包络都导；悬挑只提示不限制（ADR-0008）
- 剖面靠切线求交；切线自动选穿过最多体块处；悬空如实标出（ADR-0009）
- 深化 schema 是现有语义模型的派生视图；一份主 schema + 三个导出投影；schema 毫米、内部米（ADR-0010）
- 轴测立面画近侧（x1/z1），排序键与屏幕深度同向；换视角必须同时改两者（ADR-0011）
- 深化出口走 bridge（Python + MCP）：几何仍由 massing.mjs 算一次，依赖只进 bridge/requirements.txt（ADR-0012）
- 概念平面走骨架驱动的四步管线：骨架 → 单元块 → Power 多边形 → 选择性吸附（ADR-0013，算法细节见 `docs/design/floor-plan-algorithm.md`）

- 场地升为第 1 阶段（阶段总数 10）：site 在 brief 前，stageDone 读 sites.boundary（ADR-0014）

编号约定：`docs/adr/` 只放「决定」（短文档），算法推导、实测数据与论文对照放 `docs/design/`，避免同一编号出现两份文件。