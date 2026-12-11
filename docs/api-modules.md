# API 模块清单

统计命令：`ls -d packages/api/src/modules/*/`（共 20 个模块目录）。
判定方式：对每个模块目录执行 `ls`，按文件名匹配 `controller` / `service`（大小写不敏感）。
统计时间：2026-12-06。

| 模块 | controller | service | 对应文件 |
| --- | --- | --- | --- |
| agent | 有 | 无 | agent.controller.ts |
| ai | 无 | 有 | ai.service.ts |
| asset | 有 | 有 | asset.controller.ts、asset.service.ts |
| attachment | 有 | 有 | attachment.controller.ts、attachment.service.ts |
| backcheck | 有 | 无 | backcheck.controller.ts |
| case | 有 | 有 | case.controller.ts、case.service.ts |
| chain | 有 | 无 | chain.controller.ts |
| db | 无 | 无 | — |
| debate | 有 | 有 | debate.controller.ts、debate.service.ts |
| image | 有 | 有 | image.controller.ts、image.service.ts |
| massing | 有 | 有 | massing.controller.ts、massing.service.ts |
| memo | 有 | 有 | memo.controller.ts、memo.service.ts |
| meta | 有 | 无 | meta.controller.ts |
| package | 有 | 有 | package.controller.ts、package.service.ts |
| project | 有 | 有 | project.controller.ts、chain.service.ts |
| settings | 有 | 有 | settings.controller.ts、settings.service.ts |
| static | 无 | 无 | — |
| style | 有 | 有 | style.controller.ts、style.service.ts |
| update | 有 | 有 | update.controller.ts、update.service.ts |
| zoning | 有 | 有 | zoning.controller.ts、zoning.service.ts |

## 汇总

- 模块目录总数：20
- 含 controller：17（agent、asset、attachment、backcheck、case、chain、debate、image、massing、memo、meta、package、project、settings、style、update、zoning）
- 含 service：14（ai、asset、attachment、case、debate、image、massing、memo、package、project、settings、style、update、zoning）
- 两者都没有：2（db、static）

## 备注

- `project` 目录下的 service 文件名为 `chain.service.ts`，不是 `project.service.ts`，但计入 service。
- `ai`、`db`、`static` 没有 controller，其中 `ai` 仅有 service，`db` 与 `static` 两者皆无。
