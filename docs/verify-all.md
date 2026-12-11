# 全量验证记录

- 执行时间：2026-12-06 20:40（UTC+8）
- 执行目录：`/Users/sisia-mac/数据/_agent_ops/wt/archai`
- 运行时：Node v22.23.4 / npm 10.9.9
- 本轮性质：只做检查，未改动任何源码，仅新增本文件

## 1. npm run typecheck

命令：`npm run typecheck 2>&1 | tail -3`

```
> archai-studio@1.3.0 typecheck
> tsc -b packages/core packages/api --pretty false

```

退出码 0。

结论：`packages/core` 与 `packages/api` 两个 project 编译通过，无 TypeScript 报错，无增量构建残留错误。

## 2. npm test

命令：`npm test 2>&1 | tail -3`

```
    Isolate  59 workers spawned · ~119ms startup each (spawn + environment, per file)
             at least ~886ms faster with isolate: false — reuses workers across files instead of one per file
```

退出码 0。

说明：`tail -3` 正好落在 vitest 5 结尾的性能提示块上，真正的汇总行在其上方，原样摘录如下：

```
 Test Files  59 passed (59)
      Tests  395 passed (395)
   Duration  5.51s (import 69%, tests 19%, transform 9%, setup 2%, worker 1%)
```

结论：59 个测试文件、395 项用例全部通过，无失败、无跳过、无未处理错误。与 `README.md` 中记录的「395 项，59 个文件」一致，计数无需同步。本轮未新增/删除测试文件，测试套件数与模块数均无变化。

## 3. npm run lint:arch

命令：`npm run lint:arch 2>&1 | tail -3`

```
> archai-studio@1.3.0 lint:arch
> eslint packages --max-warnings=0

```

退出码 0。

结论：架构边界 lint（`eslint packages --max-warnings=0`）全绿，零 error、零 warning，分层依赖约束未被破坏。

## 三项汇总

| 检查项 | 退出码 | 结论 |
| --- | --- | --- |
| `npm run typecheck` | 0 | 通过，无 TS 错误 |
| `npm test` | 0 | 通过，59 文件 / 395 用例全绿 |
| `npm run lint:arch` | 0 | 通过，0 error / 0 warning |

## 环境前提（复跑注意）

PATH 上默认的 `node` 是 v20.20.2（沙箱运行时自带），低于 `package.json` 的 `engines: node >=22`，也低于 `scripts/deepen-export.mjs` 要求的 ≥22.18。在该版本下跑 `npm test` 会出现两处误导性结果：

- `tests/unit/deepen-export.test.ts` 两个用例失败，stderr 提示 `Unknown file extension ".ts"`，脚本自身已说明「需要 Node ≥ 22.18（当前 v20.20.2）：类型剥离默认开启，才能直接 import .ts」；
- vitest 的 DefaultReporter 在打印失败时崩溃：`TypeError: Map.groupBy is not a function`。

两者都不是代码问题，是 Node 版本问题。本记录全部基于 Node 22.23.4。复跑前先切换：

```sh
export PATH="$HOME/.local/opt/node/bin:$PATH"
node -v   # 期望 v22.x
```
