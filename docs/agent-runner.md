# Agent Runner：`~/数据/_agent_ops` 串行任务机

> 范围：本文只描述 `~/数据/_agent_ops` 这一层的调度与执行机制，不涉及 archai 仓库内的业务代码。
> 用途：换机器或重装后，按本文复现「队列 → 执行 → 测试 → 判定 → 提交 → 报告」这条流水线。

一句话概括：`daemon.sh` 是常驻调度器，`run_task.py` 是单任务执行器，`extract.py` 是报告阶段的日志抽取器，`status.sh` 是链外的状态采样器。四者只通过文件和子进程协作，没有服务、数据库或消息队列。

这套设计的四个取舍：worktree 隔离（`reset` / `clean` 不伤主仓库）、文件队列（崩溃可恢复，任务就是文件）、先基线后改动（区分“原本就红”与“改坏了”）、报告与 patch 分离（人看报告，机器重放 patch）。

## 1. 四个组件

| 文件 | 职责 | 输入 | 输出 | 调用方 |
|---|---|---|---|---|
| `daemon.sh` | 常驻串行调度：archai / tarot 交替取队列，逐个同步执行 | `queue/` 下 `aa*` / `at*` 任务文件、`STOP` 哨兵 | `daemon.log` | 人工 `nohup` 启动；无人调用它 |
| `run_task.py` | 单任务执行：加锁、清场、构建、基线/改后测试、调 doubao、判定、提交、报告、归档 | 项目名、任务文件路径 | `logs/`、`reports/`、`done/`、`run.log`、git 提交 | `daemon.sh` |
| `extract.py` | 从 doubao 原始日志抽取最终答复 | 一个日志文件路径 | stdout 文本 | `run_task.py`（报告组装时一次） |
| `status.sh` | 旁路状态采样：进程、队列、报告、worktree 脏文件汇总成一行 | 现有目录与 `daemon.log` | `status.txt`（追加） | 人工或定时任务；不被链内调用 |

关键点：`done/` 只代表“任务文件已处理完”，不代表成功；成功与否看报告里的 `verdict`。

### 关键常量

| 常量 / 参数 | 值 | 位置 |
|---|---|---|
| `TRYLIMIT` | 2100s | `run_task.py`，单次 doubao 上限 |
| `MAXTRY` | 2 | `run_task.py`，同一任务最多尝试次数 |
| 测试超时 | 1800s | `run_task.py` 的 `run_tests`，baseline / after 各一次 |
| 构建超时 | 900s | `run_task.py`，archai 预构建 |
| 普通 shell 超时 | 600s | `run_task.py` 的 `sh`，git 等短命令 |
| 任务间隔 / 空队列等待 | 10s / 120s | `daemon.sh` |

## 2. 目录与产物

```text
~/数据/_agent_ops/
├── daemon.sh                  # 常驻调度器
├── run_task.py                # 单任务执行器
├── extract.py                 # 日志 → 答复正文
├── status.sh                  # 状态采样器
├── STOP                       # 存在即让 daemon 退出（任务间隙检查）
├── daemon.log                 # START / RESULT / queue empty / daemon stop
├── run.log                    # 单任务执行流水（attempt、timeout、DONE）
├── status.txt                 # status.sh 每次追加一行
├── run.lock/                  # 全局运行锁，内含 pid
├── queue/                     # 待执行任务：aa* → archai，at* → tarot
├── done/
│   ├── archai/                # 已完成任务归档
│   └── tarot/
├── logs/                      # 每次运行的原始日志、测试日志、prompt
├── reports/                   # 每次运行的 md 报告与 patch
└── wt/
    ├── archai/                # archai 的 git worktree
    └── tarot/                 # tarot 的 git worktree
```

一次运行会生成一组同名文件，`<stamp>` 为 `YYYYmmdd-HHMMSS`：

- `logs/<stamp>-<proj>.log`：doubao 原始输出（含 `[cli-chat]`、JSON 结果行）。
- `logs/<stamp>-<proj>.baseline.test.log`、`.after.test.log`：改动前 / 后的 `npm test` 全量输出。
- `logs/<stamp>-<proj>.prompt.txt`：实际喂给 doubao 的完整 prompt（任务原文 + 附录 A 的固定简报）。
- `reports/<stamp>-<proj>.md`：人读报告。
- `reports/<stamp>-<proj>.patch`：`git diff --cached --binary` 的补丁快照。

报告固定包含这些字段：

```text
# <proj> - <stamp>
- 任务：<taskfile>  尝试：N
- 改动：N 文件 | <git diff --stat 末行>
- 基线测试：rc=... <摘要>
- 改后测试：rc=... <摘要>
- 判定：**<verdict>**
- 提交：<git log --oneline -1>
- 补丁：<patch 文件名> (N B)

## 任务原文
## 豆包答复        ← extract.py 的输出
## 测试尾巴        ← 改后测试最后 30 行（仅有改动时）
```

## 3. 文本流程图

```text
queue/aa*.md（archai） ──┐
queue/at*.md（tarot）  ──┤
                         ▼
daemon.sh ── 常驻串行调度
  │  每轮按 archai → tarot 顺序，各取字典序首个任务
  │  每个任务：python3 run_task.py <proj> <taskfile>   （同步等待）
  │  任务间 sleep 10；整轮无任务 sleep 120
  │  退出：STOP 文件出现（只在任务间隙检查）
  │  日志：daemon.log；run_task.py 的 stdout/stderr 合并后只取末 2 行
  ▼
run_task.py ── 单任务执行器（全程持 run.lock）
  ├─ 0  run.lock/pid 存活 → BUSY exit 9；僵尸锁 → 删除重建
  ├─ 1  工作区脏 → git reset --hard HEAD + git clean -fd
  ├─ 2  archai 且缺 packages/web/dist/index.html → npm run build
  ├─ 3  npm test（baseline）→ logs/<stamp>-<proj>.baseline.test.log
  ├─ 4  任务原文 + 固定简报（附录 A）→ logs/<stamp>-<proj>.prompt.txt
  ├─ 5  doubao --permission-mode always_allow -p -
  │       最多 2 次 × 2100s；超时先 SIGTERM 进程组，8s 后 SIGKILL
  │       stdout/stderr → logs/<stamp>-<proj>.log
  ├─ 6  本次尝试有效？worktree 脏文件 > 0 或日志含「改了什么」
  ├─ 7  有改动 → npm test（after）→ logs/<stamp>-<proj>.after.test.log
  ├─ 8  git add -A → git diff --cached --binary → reports/<stamp>-<proj>.patch
  ├─ 9  git commit "agent(<proj>): <task> [<verdict>]"
  ├─ 10 python3 extract.py <raw-log> → 答复正文
  └─ 11 写 reports/<stamp>-<proj>.md；任务移入 done/<proj>/；释放 run.lock

  产物：
    wt/<proj>        reset / clean / add / commit
    logs/            raw、prompt、baseline/after test
    reports/         md 报告 + patch
    done/<proj>/     任务归档
    run.log          单任务执行流水

extract.py（run_task.py 第 10 步调用一次）
  输入：logs/<stamp>-<proj>.log
  ├─ [cli-chat] 行 → 解析 JSON；cli_task_finished → _(finished: code, Xs)_
  ├─ {"type":"result"} 行 → result.content（最多 40000 字）
  ├─ content 非字符串 → fenced JSON（最多 12000 字）
  ├─ tool_calls → **tool calls: N**
  └─ 输出：stdout 文本 → 报告「## 豆包答复」；抽不到则 "(no result text; see raw log)"

status.sh（链外，独立运行，不被任何组件调用）
  ps 中 doubao -C 进程数
  + queue 条目数
  + reports/*.md 数、reports/*.patch 数
  + wt/archai、wt/tarot 的 git status --porcelain 行数
  + daemon.log 末行
  → 追加一行到 status.txt
```

## 4. 调用关系

```text
daemon.sh
└─ run_task.py <proj> <taskfile>           每个任务一次，同步
   ├─ git ...                              cwd = wt/<proj>
   ├─ npm run build                       仅 archai 且 dist 缺失
   ├─ npm test                            baseline；有改动再 after
   ├─ doubao ...                          最多 2 次，stdin = prompt.txt
   └─ extract.py <raw-log>                报告组装时一次

status.sh                                  独立；只写 status.txt
```

逐条说明：

1. `daemon.sh → run_task.py`：唯一的主调用边。Bash 命令替换是同步的，一个任务结束后才继续；`run_task.py` 的 stdout/stderr 合并后只留末 2 行进 `daemon.log`，完整过程在 `run.log` 和报告里。
2. `run_task.py → doubao`：`subprocess.Popen` 子进程，`start_new_session=True`；超时按进程组 `SIGTERM` → 8s → `SIGKILL`，避免留下孤儿子进程。
3. `run_task.py → npm / git`：都切到 `wt/<proj>` 执行，不碰主工作区。
4. `run_task.py → extract.py`：只在报告落盘前调用一次，取 stdout 填入「## 豆包答复」；`extract.py` 不改任何文件。
5. `status.sh`：没有任何调用方，也不调用别人；只读进程表、目录和 `daemon.log`，再追加一行到 `status.txt`。
6. 没有人调用 `daemon.sh`：靠人工或开机脚本 `nohup` 拉起；`STOP` 是唯一的停止信号。

## 5. 单任务时序

1. **调度**：`daemon.sh` 按 `archai → tarot` 顺序，各自从 `queue/` 取任务：archai 用 `grep -E '^aa[0-9]'`，tarot 用 `grep -E '^at[0-9]'`，再 `sort | head -1`，记 `START`。
2. **加锁**：`run_task.py` 检查 `run.lock/pid`。pid 还活着 → 打印 `BUSY pid=...` 并 `exit 9`；锁是僵尸 → 删除重建。
3. **清场**：工作区有脏文件就先 `git reset --hard -q HEAD` + `git clean -fdq`。这会丢弃 worktree 里所有未提交改动和未跟踪文件。
4. **预构建**：archai 若没有 `packages/web/dist/index.html`，先 `npm run build`（900s 超时）。
5. **基线**：`npm test`（1800s 超时），记录退出码和摘要（`Tests N passed` 等）。
6. **拼 prompt**：任务原文 + 固定简报（附录 A）写入 `.prompt.txt`。
7. **执行**：`doubao --permission-mode always_allow -p -`，cwd 为 worktree，stdin 为 prompt 文件，stdout/stderr 合并进 raw log；每次 2100s，最多 2 次。
8. **尝试判定**：worktree 脏文件 > 0 → 本次有效；否则日志里出现「改了什么」→ 视为“跑完但没改”；两者都没有 → 重置工作区后再来一次。这里的「改了什么」是固定简报要求的四件套标题之一，作为兜底信号。
9. **改后测试**：只有存在改动才跑 `npm test`；否则跳过。
10. **固化**：`git add -A`，生成 binary patch，提交信息带上判定：`agent(<proj>): <task> [<verdict>]`（身份 `agent-ops <agent@local>`）。
11. **报告**：调用 `extract.py` 抽答复，拼 md 报告；有改后测试则附最后 30 行测试尾巴。
12. **归档**：任务文件移到 `done/<proj>/<stamp>-<原名>`；释放锁；stdout 打印 `DONE ...`。

## 6. 判定规则

`base_rc` / `after_rc` 是两次 `npm test` 的退出码；124 表示超时。

| 条件 | `verdict` | 含义 |
|---|---|---|
| `files == 0` | `NODIFF` | 没有改动，未跑改后测试 |
| `files > 0` 且 `after_rc == 0` | `PASS` | 改后测试全绿 |
| `files > 0` 且 `base_rc == 0` 且 `after_rc != 0` | `REGRESSION(rc=N)` | 基线是绿的，被这次改动弄红了 |
| `files > 0` 且 `base_rc != 0` 且 `after_rc != 0` | `STILL_FAILING(base=...,after=...)` | 基线本来就红，改后仍红 |
| 其它 | `UNKNOWN(rc=N)` | 无法归类 |

`REGRESSION` 是唯一“基线绿、改后红”的判定，最需要人工介入。注意：`run_task.py` 无论判定如何都会提交，失败改动也进历史，靠 commit message 里的 `[verdict]` 区分；要撤销就 revert 对应提交。

## 7. 复现步骤

前置条件：

- `bash`、`python3`、`git`、Node/npm 可用。
- `doubao` CLI 支持 `--permission-mode always_allow -p -`（从 stdin 读 prompt）。
- `wt/archai`、`wt/tarot` 已是指向真实仓库的 git worktree，且 `npm test` 能跑。
- `run_task.py` 需要对 worktree 做 `git reset` / `clean` / `commit`，目录权限要够。

搭目录：

```bash
ROOT=~/数据/_agent_ops
mkdir -p "$ROOT"/{queue,logs,reports,done/archai,done/tarot}
# 放入 daemon.sh / run_task.py / extract.py / status.sh
chmod +x "$ROOT/daemon.sh" "$ROOT/status.sh"
```

先确认两个 worktree 的基线：

```bash
cd "$ROOT/wt/archai" && npm test
cd "$ROOT/wt/tarot" && npm test
```

投任务（队列文件内容就是任务原文，UTF-8）：

```bash
printf '%s\n' '在这里写任务原文……' > "$ROOT/queue/aa01-demo.md"
printf '%s\n' '另一个任务……' > "$ROOT/queue/at01-demo.md"
```

编号建议固定位数（`aa01`、`aa02`…），因为 `sort` 是字典序：`aa1`、`aa10`、`aa2` 会按字符串排。

启动：

```bash
cd "$ROOT"
rm -f STOP
nohup ./daemon.sh >> daemon.out 2>&1 &
bash ./status.sh && tail -1 status.txt
```

停止（等当前任务跑完）：

```bash
touch "$ROOT/STOP"
tail -2 "$ROOT/daemon.log"   # 应看到 daemon stop
```

`STOP` 只在任务间隙检查，不会中断正在执行的 doubao；急停需要先杀 `daemon.sh`，再杀 doubao 进程组。若 `run_task.py` 被 `SIGKILL`，锁可能残留，下次运行会按僵尸锁清理。

手工单跑（调试用，同样会提交并归档）：

```bash
cd "$ROOT"
python3 run_task.py archai queue/aa01-demo.md
```

抽查状态：

```bash
bash "$ROOT/status.sh"
tail -1 "$ROOT/status.txt"
```

## 8. 边界与注意

1. **全串行、单锁**：archai 与 tarot 共用 `run.lock`，同一时刻只有一个 doubao 在跑；`daemon.sh` 本身不加锁，锁在 `run_task.py`。
2. **`done/` 不等于成功**：任务无论 `PASS` / `REGRESSION` / `NODIFF` 都会归档；只有 `verdict=PASS` 才是“改后测试全绿”。
3. **每次运行都会提交**：判定后无条件 `git add -A` + `git commit`；失败改动也进历史。`NODIFF` 时没有新提交，报告里的“提交”是当前 HEAD。
4. **清场是破坏性的**：启动时和空尝试重试时会 `git reset --hard` + `git clean -fd`，worktree 里的未提交改动 / 未跟踪文件会被删。不要把手工调试文件放在 `wt/` 里。
5. **权限模式**：doubao 以 `always_allow` 运行，隔离靠独立 worktree，不是沙箱；任务书要明确“只改当前工作区”。
6. **耗时上限**：单次尝试 2100s，最多 2 次；基线 / 改后测试各 1800s；archai 预构建 900s。最坏情况约 2.5 小时 / 任务（不含排队）。
7. **队列顺序是字典序**：`aa1`、`aa10`、`aa2` 会按字符串排；用 `aa01`、`aa02` 这类固定位数编号。
8. **只有 `aa[0-9]` / `at[0-9]` 会被调度**：其它文件留在 `queue/`，但 `status.sh` 的 `queue=` 会把它们算进去。
9. **测试门槛只有 `npm test`**：lint / typecheck 若不包含在 `npm test` 里，不会单独拦截；需要的话改 `run_tests` 或 package script。
10. **`extract.py` 依赖日志格式**：只认 `[cli-chat]` 和 `{"type":"result"}`；CLI 输出协议变了就只得到 fallback 文案。答复正文截断 40000 字。
11. **`status.sh` 的进程数匹配串是 `[d]oubao -C`**：`[d]` 只是避免 `grep` 匹配自身，等价于统计命令行含 `doubao -C` 的进程；CLI 启动参数变化会失真。它只是抽查，不是监控，且 `status.txt` 只追加不轮转。
12. **异常任务留在 queue**：如果 `run_task.py` 在归档前崩溃，任务文件还在 `queue/`，下一轮会重跑；锁由 `finally` 释放，`SIGKILL` 残留按僵尸锁处理。

## 附录 A：`run_task.py` 追加的固定简报

以下文本会拼在每个任务原文之后，写入 `.prompt.txt`。改这段等于改所有任务的行为。

```text
【执行环境】
- 当前目录就是工作区，只在这里改文件。
- 仓库里已有前几轮的成果，直接用，不要重写。
- 改完自己跑验证并贴真实输出。
- 不要 git commit / git push。
- 禁止 watch 模式，任何命令必须自己退出。
- 若新增/删除文件导致测试套件数或模块数变化，同步 docs/接手说明.md 与 README.md 的计数。
【上下文纪律】只读任务里点名的文件；不要遍历仓库、不要 ls 全目录、不要读无关文档。
契约字段已在任务里写死，不要自己改设计。改动文件数超过 3 个就停下，只做任务要求的最小改动。
- 最后给四件套：改了什么 / 验证了什么 / 没验证什么 / 风险与下一步。
```
