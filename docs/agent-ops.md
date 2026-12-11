# Agent 自动化（agent-ops）交接说明

这套自动化跑在 `~/数据/_agent_ops`，不在产品仓库里。它按队列把任务交给 `doubao` CLI，自动完成「跑前基线 → 执行 → 跑后对比 → 提交 → 出报告」。接手的人只需要看报告、git 历史和 `run.log`。

## 1. 目录与角色

| 路径 | 作用 |
|---|---|
| `daemon.sh` | 串行调度器，轮流从 archai / tarot 队列取任务 |
| `run_task.py` | 单任务执行器，daemon 实际调用的就是它 |
| `run_task.sh` | 早期 bash 版执行器，daemon 不用，保留作参考 |
| `queue/` | 待跑任务，daemon 只读这里 |
| `queue_big/` | 历史批次目录，daemon 不读 |
| `done/<proj>/` | 已完成任务归档，文件名前加完成时间戳 |
| `logs/` | prompt、运行日志、基线/改后测试日志 |
| `reports/` | 每轮一份 `.md` 报告和一份 `.patch` 补丁 |
| `run.lock/` | 单实例锁，里面是 `pid` |
| `wt/archai`、`wt/tarot` | 两个 git worktree，任务在这里执行和提交 |

## 2. 队列命名规则

- 文件名必须匹配 `^aa[0-9]` 或 `^at[0-9]`：
  - `aa<n>-<slug>.md` → archai
  - `at<n>-<slug>.md` → tarot
- **前缀决定项目**，文件内容不决定。放错前缀，任务会被当成另一个项目的活去跑。
- 一个文件就是一个任务；`<slug>` 会进 commit message 和 `done/` 文件名，用能看懂的小写短横线名。
- daemon 每轮执行 `ls queue | grep -E '^aa[0-9]'（或 ^at[0-9]） | sort | head -1`，取字典序最小的一个。因此编号位数要统一：现在都是两位（`aa46`…`aa51`、`at34`…`at37`），一旦出现 `aa100`，它会排到 `aa46` 前面，形成插队。继续用两位数，或一次性整体升级到三位。
- 任务结束后文件被移到 `done/<proj>/<时间戳>-<原文件名>`，不会重复执行；要重跑必须手动放回 `queue/` 并改名。
- `daemon.sh` 串行调度：archai、tarot 交替，每次只跑一个；两个队列都空时睡 120 秒；根目录出现 `STOP` 文件时，跑完当前任务就退出。

## 3. run_task.py 的流程

调用方式：`python3 run_task.py <archai|tarot> <任务文件>`。daemon 就是这么调的。

### 3.1 准备与加锁

- `run.lock/pid` 存在且 pid 还活着 → 打印 `BUSY pid=...`，退出码 9。pid 已死 → 删掉旧锁继续。
- worktree 有未提交改动 → `git reset --hard -q HEAD` + `git clean -fdq`。这是硬清理，上一轮崩溃留下的未提交改动会丢。
- archai 额外预构建：`packages/web/dist/index.html` 不存在就先 `npm run build`，因为它的测试要求 dist 存在。tarot 不构建。

### 3.2 基线

- 在 worktree 里跑 `npm test`，日志写 `logs/<stamp>-<proj>.baseline.test.log`，拿退出码 `base_rc` 和汇总行。
- 汇总行用四个正则抓：`Tests N failed | M passed`、`Tests N passed`、`总计 PASS: N FAIL: M`、`PASS: N FAIL: M`。抓不到就留空，不影响判定。

### 3.3 执行

- 把任务原文加上固定执行约束拼成 prompt，写 `logs/<stamp>-<proj>.prompt.txt`。
- 起 `doubao --permission-mode always_allow -p -`，cwd 是 worktree，独立进程组，单次上限 2100 秒。
- 超时 → 先向整个进程组发 SIGTERM，8 秒后 SIGKILL。
- 最多 2 次尝试。每次结束后按下面顺序判断：
  - `git status --porcelain` 非空 → 有产出，进入对比。
  - 否则运行日志里出现「改了什么」→ 任务正常结束但没改文件，也进入对比（后面判 `NODIFF`）。
  - 两者都没有 → 空白尝试，`git reset --hard` + `git clean` 后重试。

### 3.4 对比

- 只有存在文件改动才跑第二次 `npm test`，日志 `<stamp>-<proj>.after.test.log`，拿 `after_rc`。
- 没有改动就不跑，`after_rc` 记为 `-1`。

### 3.5 提交

- `git add -A`，把完整二进制 diff 存成 `reports/<stamp>-<proj>.patch`，同时取 `git diff --cached --stat` 的最后一行做改动摘要。
- 提交信息格式：`agent(<proj>): <任务文件名去掉 .md> [<判定>]`，作者固定为 `agent-ops <agent@local>`。
- 每次提交都追加在上一轮之上，历史是累积的；下一轮的基线跑的就是这轮提交后的 HEAD。
- 没有改动时没有可提交内容，`git commit` 会空跑失败，但流程不中止，报告里写明 `NODIFF`。

### 3.6 报告与归档

`reports/<stamp>-<proj>.md` 固定包含：任务名、尝试次数、改动文件数与 stat、基线 rc/汇总、改后 rc/汇总、判定、commit、patch 大小；后面附任务原文、`extract.py` 从运行日志里抽出的豆包答复；有改动时再附测试日志最后 30 行。

最后把任务文件移到 `done/<proj>/<stamp>-<原文件名>`，在 `finally` 里释放 `run.lock`。`run.log` 记一行 `DONE <proj> <stamp> <判定> files=<n> commit=<sha>`。

## 4. 为什么每轮先跑基线

1. **HEAD 不保证是绿的。** 上一轮可能留下 `REGRESSION` / `STILL_FAILING` 的提交；worktree 只被重置到 HEAD，不是重置到「已知全绿」。没有基线，就分不清这轮失败是模型引入的，还是本来就在。
2. **判定只比较退出码。** 回归矩阵的两个输入就是 `base_rc` 和 `after_rc`；没有基线，`base_rc = 0` 这个前提不成立，回归和继承失败的区分就没了。
3. **提前暴露环境问题。** 缺 dist、Node 版本不对、fixture 缺失等，会先在基线里以非 0 暴露，而不是等模型跑了 35 分钟才发现测试根本跑不起来。基线红了也照跑，但判定语义会变（见下）。
4. **报告可追溯。** 基线日志和汇总行留在报告里，事后能看出这轮从多少失败开始、到多少结束。

## 5. 回归怎么判定

按顺序取第一个命中的分支：

| 条件 | 判定 | 含义 |
|---|---|---|
| 改动文件数 = 0 | `NODIFF` | 模型没落地任何文件，没跑改后测试，不算回归 |
| `after_rc = 0` | `PASS` | 改后全绿；即使基线是红的，也算这轮修好了 |
| `base_rc = 0` 且 `after_rc ≠ 0` | `REGRESSION(rc=N)` | 之前是绿的，这轮弄红了——真正要处理的回归 |
| `base_rc ≠ 0` 且 `after_rc ≠ 0` | `STILL_FAILING(base=N,after=M)` | 基线本来就红，改后还红；不能证明这轮没引入新失败 |
| 其他 | `UNKNOWN(rc=N)` | 兜底，理论上少见 |

要点和局限：

- 判定只看退出码，不对比失败套件名，也不对比失败数量。所以 `STILL_FAILING` 可能掩盖「原来 1 个失败，改后 5 个失败」；`PASS` 也不会记录断言数是否变少。
- 报告里的基线/改后汇总行和测试日志尾巴是人工复核入口。看到 `STILL_FAILING` 时，先 diff 两份测试日志的失败套件，再决定是不是新回归。
- `REGRESSION` 的提交仍然会进历史（commit message 里带 `[REGRESSION(rc=N)]`），不会自动回滚。修复方式是再排一个修复任务，或人工在 worktree 里改。
- `NODIFF` 也会把任务移进 `done/`，不会自动重排。

## 6. 接手检查清单

- 跑之前：`run.lock` 不存在或 pid 已死；`STOP` 不存在；daemon 是否在跑（`ps` 里找 `daemon.sh`）。
- 环境：`node -v` 必须是 22 以上。Node 20 下 vitest 5 的报告器会在汇总阶段因没有 `Map.groupBy` 崩溃，退出码非 0，看起来像测试回归，其实不是代码问题。
- 队列：只放 `queue/`，前缀和项目对上，编号位数统一。
- 跑完：看 `reports/<stamp>-<proj>.md` 的判定和测试尾巴；`git log -1` 确认 commit；`run.log` 看最后一行。
- 要复现：拿 `.patch` 在对应 worktree 的上一轮 commit 上 `git apply`。
- 不要往 `queue_big/` 放任务等它跑——daemon 不读这个目录。
