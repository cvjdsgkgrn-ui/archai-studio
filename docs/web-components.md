# Web 组件清点

统计时间：2026-12-06，仓库 `archai`（本地工作区）。

## 统计口径

只统计以下两条命令的输出，不做其他目录遍历：

```bash
ls packages/web/src/components/*.tsx 2>/dev/null | wc -l
ls packages/web/src/pages/*.tsx 2>/dev/null | wc -l
```

## 统计结果

| 目录 | .tsx 文件数 |
| --- | --- |
| `packages/web/src/components/` | 7 |
| `packages/web/src/pages/` | 0 |

`packages/web/src/pages/` 目录当前不存在，因此第二条命令 glob 无匹配，计数为 0。

## 组件文件（前 10 个）

实际只有 7 个，全部列出：

1. `Button.tsx`
2. `Callout.tsx`
3. `Card.tsx`
4. `ErrorNote.tsx`
5. `Field.tsx`
6. `Layout.tsx`
7. `StageNav.tsx`

## 维护提示

本文件是快照，不是权威来源。增删 `components/` 下的 `.tsx` 文件后重跑上面两条命令并更新数字与清单即可。
