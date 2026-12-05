# archive-map.js 导出清单

`archive-map.js` 属于 tarot 工作树，本仓库（archai）没有该文件，因此这条检查在 tarot 工作树执行。

- 仓库：`/Users/sisia-mac/数据/_agent_ops/wt/tarot`
- 文件：`site/assets/js/archive-map.js`
- 执行命令：

```bash
cd "/Users/sisia-mac/数据/_agent_ops/wt/tarot"
node --input-type=module -e "import('./site/assets/js/archive-map.js').then(m=>console.log(Object.keys(m).join(' ')))"
```

- 实际输出（2026-12-06）：

```text
default items reachableFrom rooms validateLayout walkableRate
```

## 导出名单（共 6 个）

| 序号 | 导出名 |
| --- | --- |
| 1 | `default` |
| 2 | `items` |
| 3 | `reachableFrom` |
| 4 | `rooms` |
| 5 | `validateLayout` |
| 6 | `walkableRate` |

其中 `default` 为默认导出，其余 5 个为具名导出。
