# 待办标记扫描报告（packages / scripts）

扫描四个标记词：TODO（英文待办）、FIXME（已知缺陷）、待补（中文占位）、XXX（待确认）。

结论：**packages/ 命中 0 条，scripts/ 命中 4 条；这 4 条全部是 docs 体检脚本自身的规则文案和字面量，没有一条是真实待办。**

## 扫描范围

- 目录：`packages/`、`scripts/`
- 扩展名：`*.ts`、`*.mjs`
- 排除：`node_modules`
- 上限：`head -20`（实际命中 4 条，未触发截断）

执行命令（在仓库根目录运行）：

```bash
grep -rn "TODO\|FIXME\|待补\|XXX" packages/ scripts/ --include=*.ts --include=*.mjs 2>/dev/null | grep -v node_modules | head -20  # <!-- check-docs:allow-placeholder -->
```

> 报告正文天然包含扫描词本身，会被 `scripts/check-docs.mjs` 的“正文不得出现占位词”规则拦下。包含扫描词的命令行与原始输出行，行尾追加了 `<!-- check-docs:allow-placeholder -->` 豁免标记；表格中则把词写成「词（说明）」的形式，同样属于该脚本放行的“紧跟非空括号说明”。

## 原始输出（4 条）

```text
scripts/check-docs.mjs:9:// 2. 正文不出现 `TODO` / `待补` 占位。两种“明确说明”的情况放行：  <!-- check-docs:allow-placeholder -->
scripts/check-docs.mjs:11://    - 占位词后紧跟非空括号说明，如 `TODO（等 X 合并后再补）`。
scripts/check-docs.mjs:38:  if (word !== 'TODO') return true;  <!-- check-docs:allow-placeholder -->
scripts/check-docs.mjs:72:      for (const m of line.matchAll(/TODO|待补/g)) {  <!-- check-docs:allow-placeholder -->
```

## 逐条分类

| # | 文件:行号 | 命中词 | 原文要点 | 类型 | 真实待办 |
| - | - | - | - | - | - |
| 1 | scripts/check-docs.mjs:9 | TODO（英文）、待补（中文） | 注释：正文不出现占位词，两种“明确说明”的情况放行 | 规则文案（文件头注释） | 否 |
| 2 | scripts/check-docs.mjs:11 | TODO（英文） | 注释：占位词后紧跟非空括号说明的举例 | 规则文案（注释中的示例） | 否 |
| 3 | scripts/check-docs.mjs:38 | TODO（英文） | 判断命中词是否为待办标记的字面量比较 | 代码字面量（判定逻辑） | 否 |
| 4 | scripts/check-docs.mjs:72 | TODO（英文）、待补（中文） | 逐行用正则扫描占位词 | 正则字面量（扫描规则） | 否 |

四条命中都落在同一个文件 `scripts/check-docs.mjs`：这个脚本的职责就是检查文档里有没有占位词，所以它必须把词本身写进注释和正则。属于“检测器描述被检测对象”，不是需要补的活。

## 按类型汇总

| 待办类型 | 字面命中 | 真实待办 | 说明 |
| - | - | - | - |
| TODO（英文待办） | 4 | 0 | 全部来自 `scripts/check-docs.mjs` 的注释、判定与正则 |
| FIXME（已知缺陷） | 0 | 0 | 未出现 |
| 待补（中文占位） | 2 | 0 | 均为规则文案中的举例与扫描正则 |
| XXX（待确认） | 0 | 0 | 未出现 |

## 真实待办清单

无。当前 `packages/` 与 `scripts/` 下的 `.ts` / `.mjs` 文件中没有未完成的待办标记，无需排期。

## 覆盖边界（这份报告不证明什么）

- 只看 `*.ts`、`*.mjs`。`.tsx`、`.js`、`.vue`、`.md`、`.json` 等未扫，前端与配置里的待办可能漏掉。
- 只看 `packages/`、`scripts/`。`server/`、`apps/`、`desktop/`、`docs/` 等其他目录未扫。
- grep 是子串匹配，`TODOS`、`FIXME_OLD` 这类也会命中（本次没有）。
- `head -20` 上限本次未触发；条目超过 20 时报告只保留前 20 条，需要全量时去掉 `head` 重扫。
- 只统计“字面标记”，不代表对应代码没有未完成的功能；没有标记不等于没有欠账。

## 复核方式

改动后跑 docs 体检（`node scripts/check-docs.mjs`）：md 文件数由 78 变为 79，本文件占位符违规 0：

```text
docs 检查（79 个文件）
合计 7 处不合规（标题 0 / 占位符 0 / 路径 7），涉及 5 个文件。
```

那 7 处路径违规是改动前就存在的历史项（集中在 `docs/eslint-rules.md`、`docs/web-components.md` 等文件），本次没有新增，也没有顺手改。
