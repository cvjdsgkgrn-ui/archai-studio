# API 模块契约清单

统计日期：2026-12-06
统计口径：只做静态文件存在性统计，不解析装饰器、不推断路由前缀与方法签名。下文所有数据均来自 `packages/api/src/modules` 下的实际目录与文件名。

## 模块目录清单

命令 `ls packages/api/src/modules` 的原始输出（共 20 个模块目录）：

```text
agent
ai
asset
attachment
backcheck
case
chain
db
debate
image
massing
memo
meta
package
project
settings
static
style
update
zoning
```

## 模块对照表

判定规则：对该 module 目录执行 `ls *.controller.ts 2>/dev/null` 有输出记为「有」，否则记为「无」；service 列同口径，匹配 `*.service.ts`。

| # | module | controller | service |
|---|--------|-----------|---------|
| 1 | agent | 有 | 无 |
| 2 | ai | 无 | 有 |
| 3 | asset | 有 | 有 |
| 4 | attachment | 有 | 有 |
| 5 | backcheck | 有 | 无 |
| 6 | case | 有 | 有 |
| 7 | chain | 有 | 无 |
| 8 | db | 无 | 无 |
| 9 | debate | 有 | 有 |
| 10 | image | 有 | 有 |
| 11 | massing | 有 | 有 |
| 12 | memo | 有 | 有 |
| 13 | meta | 有 | 无 |
| 14 | package | 有 | 有 |
| 15 | project | 有 | 有（`chain.service.ts`） |
| 16 | settings | 有 | 有 |
| 17 | static | 无 | 无 |
| 18 | style | 有 | 有 |
| 19 | update | 有 | 有 |
| 20 | zoning | 有 | 有 |

汇总：20 个模块目录，17 个含 controller，14 个含 service（其中 `project/` 的 service 文件名为 `chain.service.ts`，无 `project.service.ts`）。

## 原始扫描输出

逐目录执行 `ls *.controller.ts *.service.ts 2>/dev/null` 的结果：

```text
== agent
agent.controller.ts
== ai
ai.service.ts
== asset
asset.controller.ts
asset.service.ts
== attachment
attachment.controller.ts
attachment.service.ts
== backcheck
backcheck.controller.ts
== case
case.controller.ts
case.service.ts
== chain
chain.controller.ts
== db
== debate
debate.controller.ts
debate.service.ts
== image
image.controller.ts
image.service.ts
== massing
massing.controller.ts
massing.service.ts
== memo
memo.controller.ts
memo.service.ts
== meta
meta.controller.ts
== package
package.controller.ts
package.service.ts
== project
chain.service.ts
project.controller.ts
== settings
settings.controller.ts
settings.service.ts
== static
== style
style.controller.ts
style.service.ts
== update
update.controller.ts
update.service.ts
== zoning
zoning.controller.ts
zoning.service.ts
```

## 已知边界

- 本表只反映文件名，不代表 controller 是否已注册到 Nest 模块、是否暴露了路由，也不代表 service 是否为该 module 独占。
- `ai/` 只有 service 没有 controller，属于内部能力提供方；`db/`、`static/` 两者皆无，属于非 HTTP 层目录。
- `project/` 只有 `chain.service.ts`，若后续需要按 module 名对齐 service 命名，这是一个待确认点。
