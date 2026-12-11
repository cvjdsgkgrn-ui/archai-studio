# 体块（massing）模块

源文件：`packages/core/src/geometry/massing.ts`。职责是把「分区」转成可建造的灰盒体块，并导出 OBJ（两种口径）、轴测 SVG、参数规则。

三条口径（与 ADR 对齐）：

- footprint = 分区边界，不含出图间距（ADR-0001）；
- GFA = 各层实际轮廓累加，另附「首层 × 层数」的包络口径（ADR-0008）；
- 标高是独立实体，构件用 `levelId` 引用（ADR-0005）。

## 单位约定

- 长度一律为米（m），面积为平方米（m²）。
- 分区 `x / y / w / h` 是基地尺寸的百分比（0–100），派生体块时换算成米：`ox = x/100 * site.width`，`oy = y/100 * depth`；`oy` 从南边界起算。
- OBJ：原点在基地西南角，`+x` 向东，`+z` 向北，`+y` 向上，文件头注明「单位：米」。
- 比率（`far`、`density`、`embedRatio`）无量纲。

## 导出的类型

### `SiteInfo`

基地信息。字段：`width`（东西向，m）、`depth`（南北向，m）、`area`（m²）、`vertical?`（竖向信息：高差 `drop`、低侧、基准、地下室）、`setbacks?`（四边退距，m）、`latitude?`。

注意：`siteOf` / `siteOfMassing` 只产出 `width / depth / area / vertical`，`setbacks` 与 `latitude` 是类型上的预留字段，当前不会被填充。

### `ZoningLike`

入参形状，不要求完整分区对象。字段：

| 字段 | 含义 | 单位 |
| --- | --- | --- |
| `site_w` / `site_d` | 基地宽 / 深 | m |
| `site_area` | 基地面积，缺省按 `site_w × site_d` | m² |
| `site_data.vertical` | 竖向信息，原样透传 | — |
| `zones[].x` / `y` / `w` / `h` | 分区左下角坐标与尺寸，相对基地的百分比 | %（0–100） |
| `zones[].floors` | 层数；`0` 或缺省表示按功能名查层数表 | 层 |
| `zones[].baseElev` | 楼面基准标高，默认 `0`（±0.000） | m |
| `zones[].kind` | `volume` / `support`；其它值不参与体块派生 | — |
| `zones[].id` / `label` / `color` / `note` | 标识、名称、颜色、备注 | — |

### `DerivedBlock`

由分区直接派生的体块（几何已全部转为米）：

`id`、`zone_id`、`label`、`kind`（`volume` | `support`）、`mW` / `mD`（首层宽深，m）、`ox` / `oy`（西南角坐标，m）、`layers`（层数）、`floorH`（层高，m）、`baseElev`（基准标高，m）、`color`、`note`、`heights`（逐层高度，m）、`mH`（总高 = 各层高度之和，m）。

### `MassingBlock extends DerivedBlock`

可编辑体块，额外三个可选字段：

- `insets`：逐层四边收进量，`{ n, s, e, w }`，m；正数收进，负数悬挑；
- `levelId`：引用的标高实体 id（截断到 12 字符）；
- `slabThickness`：楼板厚度，m，`0.1–0.6`，默认 `DEFAULT_SLAB`。

### `MassingRules`

`buildRules` 的返回对象，给前端与导出共用。主要字段与单位：

| 字段 | 含义 | 单位 |
| --- | --- | --- |
| `project` | 项目名 | — |
| `unit` | 固定 `'m'` | — |
| `site.width` / `depth` / `area` | 基地尺寸与面积，保留 1 位小数 | m / m² |
| `site.vertical` | 竖向信息或 `null` | — |
| `site.outdoorGround` | 室外地坪标高（高侧为 0，低侧为 `+drop`） | m |
| `summary.blocks` | 体块数 | 个 |
| `summary.footprint` | 各体块首层轮廓面积之和（`Σ mW×mD`，不含收进） | m² |
| `summary.gfa` | 各层实际轮廓累加 | m² |
| `summary.gfaEnvelope` | 首层 × 层数（忽略退台） | m² |
| `summary.gfaDiff` | 包络 − 实际 | m² |
| `summary.far` | 容积率 = `gfa / site.area` | — |
| `summary.density` | 密度 = `footprint / site.area` | — |
| `summary.maxHeight` | 最高体块 `mH` | m |
| `blocks[]` | 逐块规则，见下 | — |
| `heightOrder` | 按 `mH` 从高到低排列的 label | — |
| `hints` / `components` / `componentSummary` | 约束提示、构件映射、构件汇总 | — |
| `levels` | 传入的标高实体（未传为空数组） | — |
| `propertySets` | `{ schema, units, summary }`，构件属性集 | — |
| `levelBasisNote` / `areaBasis` / `heightBasis` / `levelBasis` / `objBasis` | 各口径的文字说明 | — |
| `tip` | 体量统领建议 + 约束提示文案 | — |

`blocks[]` 每项：`label`；`position {x,y}`（m）；`size {w,d}`（m）；`layers`；`floorHeight`（均层高，m）；`floorHeights`（逐层高度，m）；`baseElevation` / `topElevation`（m）；`levels[]`（逐层 `elevation / height / netHeight / embedDepth / embedRatio / level / label`，长度 m）；`levelSummary`；`height`（m）；`gfa` / `gfaEnvelope`（m²）；`hasSetback`（布尔，是否退台）；`floors[]`（逐层 `{ index, w, d, area, insets }`，m / m²）；`setback`（建议退让距离 = `mH×0.1+1`，m，与 `hasSetback` 区分）；`note`。

## 导出的函数

### `siteOf(zoning: ZoningLike): SiteInfo`

从分区读取基地。`width` 缺省 80 m、`depth` 缺省 60 m，`area` 优先取 `site_area`，否则 `width×depth`；`vertical` 取 `site_data.vertical`。

### `siteOfMassing(massing, zoning = null): SiteInfo`

`massing` 为 `{ rules?: { site?: Partial<SiteInfo> } } | null`。传了 `zoning` 就等价于 `siteOf(zoning)`；没传则回落到 `massing.rules.site` 快照（要求 `width > 0 && depth > 0`），用于分区已删除但体块还在的情况；两者都没有时回落 80 × 60 m、面积 4800 m²。

### `deriveBlocks(zoning: ZoningLike): { site: SiteInfo; blocks: DerivedBlock[] }`

只取 `kind` 为 `volume` / `support` 的分区。宽深与坐标按百分比换算成米并保留 1 位小数；层数取 `max(1, zone.floors || 默认层数表)`（剧场 4、展厅 2、阅览/教室/客房 3、办公 4、住宅 6、门厅/咖啡/后勤 1、商业/多功能/排练 2；未命中时 `support` 为 2、其余为 4）；`floorH` 固定 3.6 m，`heights` 为等高的 3.6 m × 层数，`mH` 为高度之和。

### `normalizeInsets(input: unknown, layers = 1): { n; s; e; w }[]`

把逐层收进量规整成恰好 `layers` 项，缺项补 `{0,0,0,0}`。每边 `clamp(-6, 50)` m（正数收进，负数悬挑），保留 2 位小数。

### `footprintOf(block, index = 0): { w; d; ox; oy; area }`

某层的实际轮廓：首层轮廓减去该层四边收进，宽深下限 0.5 m；`ox / oy` 加上西侧 / 南侧收进量；`area = w×d`。入参为 `{ mW?, mD?, ox?, oy?, insets? }`，输出长度 m、面积 m²，保留 2 位小数。

### `gfaOf(block): { actual; prism; diff; setback }`

`actual` = 各层 `footprintOf(i).area` 累加（m²）；`prism` = `mW×mD×layers`（首层满轮廓，m²）；`diff` = `prism − actual`；`setback` 为布尔，`actual < prism − 0.01` 即视为有退台。入参 `{ mW?, mD?, layers?, insets? }`。

### `normalizeHeights(input: unknown, layers = 1, floorH = 3.6): number[]`

逐层高度数组。每个值 `clamp(2.2, 8)` m；若数组长度与 `layers` 不一致，视为旧数组作废，按 `floorH` 重排为等高层高（不猜用户意图）；`layers` 夹紧到 1–40，结果保留 2 位小数。

### `floorsOf(block): { index; height; bottom; top }[]`

逐层累计标高，从块基面 `0` 起算（不含 `baseElev`，调用方需自行叠加）。`heights` 缺失时按 `normalizeHeights(null, layers || 1, floorH || 3.6)` 生成。单位 m，保留 2 位小数。

### `normalizeBlocks(blocks: unknown, site: SiteInfo): MassingBlock[]`

清洗前端或库里的脏数据，逐块夹紧：`mW / mD` 默认 6 m、范围 2 m 至基地对应边长；`ox / oy` 保证体块落在基地内；`layers` 1–40；`floorH` 2.2–8 m；`baseElev` −60–60 m；`slabThickness` 0.1–0.6 m（默认 `DEFAULT_SLAB`）。`heights` 经 `normalizeHeights` 生成，`layers` 改取 `heights.length`，`floorH` 输出为逐层高度的均值；`label` 截断 30 字符，`note` 截断 200 字符；`insets` 补齐到层数；`levelId` 截断 12 字符。非对象项直接跳过。

### `buildObjPerFloor(blocks, site, name = 'massing'): string`

逐层出块 OBJ：每层按实际轮廓出 8 顶点 6 面，顶点数 `8 × 总层数`，面数 `6 × 总层数`。对象名 `label_F{层号}`，退台层追加 `_退台`，并写注释行（该层宽深、层高、楼面标高）。逐层标高取自 `levelsOf(b, site)`。单位米，原点与轴向见文首约定。

### `buildObjEnvelope(blocks, site, name = 'massing'): string`

整体包络 OBJ：每块只用首层轮廓 `mW×mD` 与总高 `baseElev + mH` 出一个 8 顶点 6 面盒子，退台信息丢失。有退台时插入注释，写出「实际 GFA」与「包络折算 GFA」。

### `buildObj(blocks, site, name = 'massing', mode: 'per-floor' | 'envelope' = 'per-floor'): string`

导出入口：`mode='envelope'` 走 `buildObjEnvelope`，否则走 `buildObjPerFloor`（默认逐层出块，与 GFA 口径一致）。

### `projectIso(x, y, z): { x; y }`

等轴测投影：`x' = (x − z)·cos30°`，`y' = (x + z)·0.5 − y`。输入为米，输出为同尺度的绘图单位（未缩放）；`y` 向上为正，因 SVG 的 y 向下增大，所以取减号。`buildAxo` 会先按基地中心平移再统一缩放。

### `buildAxo(blocks, site, name = 'massing'): string`

轴测 SVG，画布 960 × 620（`viewBox` 单位，非米），四周留白 70。步骤：按全部体块与基地四角求投影包围盒 → 等比缩放居中 → 画家算法按 `ox + oy` 升序（远到近）绘制 → 每块画顶面与近侧两面（`x = x1`、`z = z1`），按逐层累计标高画楼层线。体块面积大于基地面积 1/90 时在顶部标注 `label · nF`。左下角比例尺 10 m，长度按投影后的 `10 × scale × cos30°` 计算。抬头文字含基地尺寸、最高点、`drop` 高差与「单位：米」。

### `buildRules(blocks, site, name = '', levels: readonly StoredLevel[] = []): MassingRules`

汇总规则：`summary` 的 footprint / gfa / gfaEnvelope / gfaDiff / far / density / maxHeight，逐块规则（含逐层标高、净高、埋深比、退台布尔与建议退让距离），`heightOrder`，`hints`，`components` 与 `componentSummary`，`levels`（未传则空数组），`propertySets`，以及 `areaBasis / heightBasis / levelBasis / objBasis` 等口径文字与 `tip`。长度 m、面积 m²、比率无量纲；面积保留 1 位、比率与标高保留 2 位。

### `massingExports(massing, site): { obj; objEnvelope; axo; rules }`

一次性导出四件：`obj`（逐层出块）、`objEnvelope`（整体包络）、`axo`（轴测 SVG）、`rules`（规则）。入参 `massing = { name?, blocks: MassingBlock[], levels?: StoredLevel[] }`，`name` 缺省 `'massing'`；`site` 为 `SiteInfo`。

## 典型调用顺序

1. 有分区时 `deriveBlocks(zoning)`，或从库里的 `massing.rules.site` 取基地（`siteOfMassing`）；
2. 用户改过层数 / 层高 / 占地后，用 `normalizeBlocks(blocks, site)` 清洗；
3. 按需调用 `buildObjPerFloor` / `buildObjEnvelope` / `buildAxo` / `buildRules`，或直接 `massingExports` 一次取全套；
4. 需要逐层标高与埋深判定时，以 `buildRules` 的输出为准（`levels[]` 与 `levelSummary`），不要在外部另算一套。
