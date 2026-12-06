# 构建流水线（build / clean / hooks）

本文只讲三件事：`npm run build` 的顺序、`npm run clean` 到底删什么、`npm run hooks:install` 装什么。依据是仓库根 `package.json`、`scripts/clean.mjs`、`scripts/install-hooks.sh`。

## build 的顺序

`package.json` 里 `build` 的原文是一条 `&&` 串联：

```
npm run clean && npm run build -w @archai/core && npm run build -w @archai/api && npm run build -w @archai/web
```

拆开就是四步，顺序固定：

| 序号 | 命令                            | 产出                 |
| ---- | ------------------------------- | -------------------- |
| 1    | `npm run clean`                 | 删掉旧产物与增量缓存 |
| 2    | `npm run build -w @archai/core` | `packages/core/dist` |
| 3    | `npm run build -w @archai/api`  | `packages/api/dist`  |
| 4    | `npm run build -w @archai/web`  | `packages/web/dist`  |

`&&` 连接意味着任一步非零退出，整条命令立刻中断，后面的步骤不会执行。所以看到 "build 失败" 时，先确认失败在第几步，第 4 步失败不影响前三个 dist 的存在。

顺序为什么不能换：

- **clean 必须第一**：`tsc -b` 是增量构建，只删 dist 不删 `.tsbuildinfo` 会让第 2、3 步静默什么也不做（详见下节）。
- **core 在 api 之前**：api 依赖 `@archai/core` 的类型与运行时导出，core 的 dist 不存在时 api 的 tsc 直接模块解析失败。
- **web 在最后**：web 走 vite（`clean.mjs` 注释里记录的就是 vite 报 `failed to resolve import @archai/core`），需要 core 的 dist 先就位；web 也不在 `typecheck` 的 `tsc -b` 范围里（那条命令只列了 core 与 api）。

同一套构建被三个入口复用：

- `npm start`：`prestart` 先自动跑完整的 `npm run build`，再 `node packages/api/dist/main.js`。
- `npm run dev`：`predev` 只跑 `npm run build -w @archai/core`，因为 api / web 的 dev 由 `concurrently` 起各自的 watch 进程，不需要预先生成 dist，而 core 作为被依赖方必须先有一次产物。
- `npm run build`：CI 与本地全量验证用。`verify` 不调用 build，两者不要互相替代。

另有两条 legacy 入口 `start:legacy` / `dev:legacy` 直接跑 `server/src/main.mjs`，不经过上面任何一步，跟 `packages/*` 的产物无关。

## clean 删什么

`npm run clean` → `node scripts/clean.mjs`。删除范围是写死在 `TARGETS` 里的 6 个路径，一个不多、一个不少：

| 路径                                 | 类型     |
| ------------------------------------ | -------- |
| `packages/core/dist`                 | 构建产物 |
| `packages/api/dist`                  | 构建产物 |
| `packages/web/dist`                  | 构建产物 |
| `packages/core/tsconfig.tsbuildinfo` | 增量缓存 |
| `packages/api/tsconfig.tsbuildinfo`  | 增量缓存 |
| `packages/web/tsconfig.tsbuildinfo`  | 增量缓存 |

行为细节：

- 每个路径先 `existsSync` 判断，不存在就跳过，不会报错。
- 每删一项计数，结束打印 `清理完成：移除 N 项构建产物与增量缓存`。N 小于 6 是正常现象，说明有几项本来就没生成。
- 不碰源码、`node_modules`、测试产物、覆盖率目录，只处理上面 6 项。

为什么非删 `.tsbuildinfo` 不可 —— 这是 clean 存在的唯一理由：`tsc -b` 靠 `.tsbuildinfo` 判断「要不要重新生成」。如果 dist 被删掉而 tsbuildinfo 留着，tsc 会认为产物已是最新，**静默什么都不做**，退出码 0，dist 却是空的，接着 vite 报 `failed to resolve import @archai/core`。`clean.mjs` 头部注释记录了这个实测复现。所以「删 dist」和「删 tsbuildinfo」必须同时发生，且必须发生在 tsc 之前。

## hooks 装什么

`npm run hooks:install` → `sh scripts/install-hooks.sh`。

只装**一个**钩子：`.git/hooks/pre-commit`。不装其他钩子，也不用 husky。

脚本按顺序做四件事：

1. 取 git 目录：`git rev-parse --git-dir`。
2. 前置检查：`scripts/pre-commit.sh` 存在且可执行，否则 exit 1。
3. 备份：`.git/hooks/pre-commit` 已存在时，复制为 `pre-commit.bak` 供回退。
4. 写入并 `chmod +x`：内容只有两行 —— `#!/bin/sh` 加 `exec "$(git rev-parse --show-toplevel)/scripts/pre-commit.sh" "$@"`。

为什么不走 husky（脚本注释里的核心约束）：本机全局 `core.hooksPath` 指向 `~/.git-hooks`（当前实测值 `/Users/sisia-mac/.git-hooks`），那里挂着 Ponytail 评审闸门。`husky install` 会改写 `core.hooksPath`，等于把全局闸门整体拆掉 —— 不是「多装一个钩子」，而是「删掉安全线」。改成写 `.git/hooks/pre-commit` 后，全局闸门仍在最外层执行，末尾再 exec 进本地这个钩子，两层按顺序跑、互不覆盖。脚本最后会打印 `core.hooksPath` 的当前值供核对，语义是「全局闸门应保持不变」。

失败回滚及其副作用：脚本开头挂了 `trap 'rm -f "$GD/hooks/pre-commit"' EXIT`，成功路径末尾用 `trap - EXIT` 取消。含义是任何中途退出都会删掉 `.git/hooks/pre-commit`，宁可没有钩子也不留半成品。要注意前置检查（第 2 步）排在备份（第 3 步）之前：若 `scripts/pre-commit.sh` 缺失或不可执行，脚本 exit 1，此时既有钩子已被 trap 删除且不会生成 `.bak`。所以重装钩子前，先确认 `scripts/pre-commit.sh` 存在且可执行。

## 相关脚本速查

| 脚本                | 内容                                                              |
| ------------------- | ----------------------------------------------------------------- |
| `verify`            | `typecheck` → `lint:arch` → `knip` → `test`                       |
| `typecheck`         | `tsc -b packages/core packages/api`，只覆盖 core 与 api，不含 web |
| `test` / `test:new` | `vitest run`（跑完即退出）                                        |
| `test:watch`        | `vitest`（watch 模式，自动化流程里不要用）                        |
| `lint:arch`         | `eslint packages --max-warnings=0`                                |
