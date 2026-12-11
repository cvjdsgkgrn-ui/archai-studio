# ArchAI Studio LoRA Caption 规范

适用于 ArchAI Studio 界面截图的 LoRA 训练 caption。每张截图对应一条 caption，一条一行，供训练脚本直接读取。本文只规定 caption 文本，不涉及训练参数与图片预处理。

## 触发词

固定为 `archai_studio_ui`，放在每条 caption 最前面，后接英文逗号。大小写、下划线、拼写均不得改动，不要翻译，也不要替换成近义词或增加第二个触发词。

## 描述顺序

前四段按固定顺序写入 caption 正文，第五段是产出前的检查项，不写进正文：

1. **界面类型**：先说这是哪一类界面，例如 project index、workflow stage、agent console、concept plan。
2. **主视觉元素**：再写画面里最显眼、最能区分该类界面的元素，例如项目卡片、分区图块、三维体块、雷达图、对话气泡。
3. **布局特征**：接着写栏位关系与空间组织，例如左侧流程栏、中央画布、右侧检查器、卡片网格、留白与细分隔线。
4. **配色**：最后写背景、文字与强调色，例如 warm off-white、graph-paper grid、charcoal、sage、clay。
5. **不写什么**：按下方“禁止写入的信息”执行；禁止项只用于自检，不用否定句写进 caption。

顺序不要调换，也不要为了凑词数把同一元素重复描述。各描述段之间用英文逗号分隔，句末用英文句号。

## 长度与语言

- 每条 30–60 个英文单词，词数含触发词。
- 只用英文，不混入中文或其它语言。
- 一条一行，不换行、不使用 Markdown 列表、不加引号。
- 只写画面可见内容，不写推测、评价、功能解释或截图之外的信息。

## 禁止写入的信息

- 具体项目名：截图里出现的项目标题、案例名一律不转写。
- 人名。
- 客户名。
- 价格、报价、金额。

界面里出现上述文字时，用泛称带过（如 project cards、a named scheme），不要逐字抄录；也不要通过文件名、URL 或编号间接暴露这些信息。

## 示范 Caption

以下 3 条对应仓库中已有的三类界面截图，未新增虚构界面。

### 项目索引（docs/screenshots/01-projects.png，49 words）

```text
archai_studio_ui, project index screen, light desktop layout, header with a small house glyph and product wordmark, three project summary cards in a row plus one dashed new-project card, left-aligned oversized serif title, faint graph-paper grid, warm off-white background, muted sage and sand accents, thin gray borders, generous empty space.
```

### 工作流阶段页（docs/screenshots/03-zoning.png，52 words）

```text
archai_studio_ui, workflow stage screen, left column listing eight numbered design stages with a dark active pill marker, central stage heading above white form and canvas cards, color-coded zoning blocks on a drawing board, right-side object inspector stack, pale graph-paper background, charcoal text, sage, clay and powder-blue fills, hairline separators, calm editorial grid.
```

### Agent 页（docs/screenshots/05-agent.png，51 words）

```text
archai_studio_ui, agent console screen, dark graphite interface with a faint square grid, left workflow rail, centered conversation column, compact user prompt bubble, long structured answer block, row of small tool chips, bottom composer with suggestion pills and a warm accent focus ring, off-white typography, muted green status dots, minimal high-contrast layout.
```

## 产出前自检

- [ ] 第一个词是 `archai_studio_ui`，后面紧跟英文逗号。
- [ ] 词数在 30–60 之间。
- [ ] 描述按“界面类型 → 主视觉元素 → 布局特征 → 配色”的顺序展开。
- [ ] 没有具体项目名、人名、客户名、价格或金额。
- [ ] 描述与对应截图一致，没有编造截图中不存在的界面或元素。
