# API 端点清单（Smoke）

统计来源（任务指定命令，2026-12-06）：

```bash
grep -rn "@Post\|@Get" packages/api/src/modules/**/*.controller.ts 2>/dev/null | head -15
```

原始输出：

```text
packages/api/src/modules/agent/agent.controller.ts:17:  @Get('tools')
packages/api/src/modules/agent/agent.controller.ts:33:  @Post('run')
packages/api/src/modules/asset/asset.controller.ts:21:  @Get('projects/:id/assets')
packages/api/src/modules/asset/asset.controller.ts:27:  @Post('projects/:id/assets')
packages/api/src/modules/attachment/attachment.controller.ts:27:  @Get('projects/:id/attachments')
packages/api/src/modules/attachment/attachment.controller.ts:33:  @Post('projects/:id/attachments')
packages/api/src/modules/attachment/attachment.controller.ts:45:  @Get('attachments/:id/file')
packages/api/src/modules/attachment/attachment.controller.ts:80:  @Get('attachments/:id/text')
packages/api/src/modules/backcheck/backcheck.controller.ts:13:  @Post('backcheck')
packages/api/src/modules/case/case.controller.ts:21:  @Get('projects/:id/cases')
packages/api/src/modules/case/case.controller.ts:27:  @Post('projects/:id/cases')
packages/api/src/modules/case/case.controller.ts:39:  @Post('projects/:id/cases/fetch')
packages/api/src/modules/case/case.controller.ts:45:  @Get('cases/:id')
packages/api/src/modules/case/case.controller.ts:63:  @Post('cases/:id/classify')
packages/api/src/modules/chain/chain.controller.ts:12:  @Get('projects/:id/chain')
```

说明：同一命令实际命中 55 行，`head -15` 只截取了前 15 行；下面的完整清单来自同一 grep（去掉 `head -15`），按 module 归类，路由为装饰器内的路径原文，未拼接 controller 前缀与全局前缀。

## 全部 HTTP 端点

| # | Module | 方法 | 路由 | 出处（文件:行） |
|---|---|---|---|---|
| 1 | agent | GET | `tools` | agent.controller.ts:17 |
| 2 | agent | POST | `run` | agent.controller.ts:33 |
| 3 | asset | GET | `projects/:id/assets` | asset.controller.ts:21 |
| 4 | asset | POST | `projects/:id/assets` | asset.controller.ts:27 |
| 5 | attachment | GET | `projects/:id/attachments` | attachment.controller.ts:27 |
| 6 | attachment | POST | `projects/:id/attachments` | attachment.controller.ts:33 |
| 7 | attachment | GET | `attachments/:id/file` | attachment.controller.ts:45 |
| 8 | attachment | GET | `attachments/:id/text` | attachment.controller.ts:80 |
| 9 | backcheck | POST | `backcheck` | backcheck.controller.ts:13 |
| 10 | case | GET | `projects/:id/cases` | case.controller.ts:21 |
| 11 | case | POST | `projects/:id/cases` | case.controller.ts:27 |
| 12 | case | POST | `projects/:id/cases/fetch` | case.controller.ts:39 |
| 13 | case | GET | `cases/:id` | case.controller.ts:45 |
| 14 | case | POST | `cases/:id/classify` | case.controller.ts:63 |
| 15 | chain | GET | `projects/:id/chain` | chain.controller.ts:12 |
| 16 | chain | POST | `projects/:id/chain` | chain.controller.ts:18 |
| 17 | debate | GET | `projects/:id/debates` | debate.controller.ts:20 |
| 18 | debate | POST | `projects/:id/debates` | debate.controller.ts:26 |
| 19 | debate | GET | `debates/:id` | debate.controller.ts:32 |
| 20 | image | GET | `cases/:id/images` | image.controller.ts:24 |
| 21 | image | GET | `cases/:id/storyboard` | image.controller.ts:30 |
| 22 | image | POST | `images/:id/cache` | image.controller.ts:48 |
| 23 | image | GET | `images/:id/file` | image.controller.ts:54 |
| 24 | massing | GET | `projects/:id/massings` | massing.controller.ts:26 |
| 25 | massing | POST | `projects/:id/massings` | massing.controller.ts:32 |
| 26 | massing | GET | `massings/:id` | massing.controller.ts:43 |
| 27 | massing | GET | `massings/:id/obj` | massing.controller.ts:61 |
| 28 | massing | GET | `massings/:id/axo` | massing.controller.ts:77 |
| 29 | massing | GET | `massings/:id/section` | massing.controller.ts:86 |
| 30 | massing | GET | `massings/:id/rules` | massing.controller.ts:100 |
| 31 | massing | GET | `massings/:id/dxf` | massing.controller.ts:106 |
| 32 | massing | GET | `massings/:id/ifc` | massing.controller.ts:118 |
| 33 | massing | GET | `massings/:id/export-summary` | massing.controller.ts:129 |
| 34 | massing | GET | `massings/:id/facade` | massing.controller.ts:144 |
| 35 | massing | GET | `massings/:id/facade.obj` | massing.controller.ts:151 |
| 36 | memo | GET | `projects/:id/memoranda` | memo.controller.ts:21 |
| 37 | memo | POST | `projects/:id/memoranda` | memo.controller.ts:27 |
| 38 | memo | POST | `projects/:id/memoranda/ask` | memo.controller.ts:37 |
| 39 | meta | GET | `health` | meta.controller.ts:31 |
| 40 | meta | GET | `meta` | meta.controller.ts:46 |
| 41 | package | GET | `backup` | package.controller.ts:25 |
| 42 | package | GET | `projects/:id/package` | package.controller.ts:38 |
| 43 | project | GET | （空） | project.controller.ts:26 |
| 44 | project | POST | （空） | project.controller.ts:32 |
| 45 | project | GET | `:id` | project.controller.ts:43 |
| 46 | project | GET | `:id/overview` | project.controller.ts:61 |
| 47 | settings | GET | （空） | settings.controller.ts:11 |
| 48 | style | GET | `projects/:id/styles` | style.controller.ts:11 |
| 49 | style | POST | `projects/:id/styles` | style.controller.ts:17 |
| 50 | update | GET | `check` | update.controller.ts:11 |
| 51 | zoning | GET | `projects/:id/zonings` | zoning.controller.ts:24 |
| 52 | zoning | POST | `projects/:id/zonings` | zoning.controller.ts:30 |
| 53 | zoning | GET | `zonings/:id` | zoning.controller.ts:41 |
| 54 | zoning | POST | `zonings/:id/duplicate` | zoning.controller.ts:59 |
| 55 | zoning | GET | `zonings/:id/svg` | zoning.controller.ts:65 |
