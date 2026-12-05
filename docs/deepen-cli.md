# 深化指令 CLI：deepen-export 与 verify-deepen

给 `archai-deepen/1` 深化指令做离线校验的两个脚本。二者共用同一份 zod schema
（`packages/core/src/schemas/deepen.ts`），只做读文件、校验、打印，不碰几何、不写盘：
几何仍由 massing 算（ADR-0010）。

## 前置

- Node ≥ 22.18。`deepen-export` 直接 `import` `.ts` 源码，靠 Node 的类型剥离；verify 用
  启动它的那个 Node 起子进程，所以两边门槛一致。低于 22.18 会报「加载 schema 失败」
  （`package.json` 的 `engines` 只写了 `>=22`，但 22.18 才默认开启类型剥离）。
- 以下命令都在仓库根目录执行。
- 如果 `node --version` 低于 22.18，先切到 22+ 再跑，否则所有校验都会失败。

## 两个脚本的关系

`verify-deepen.mjs` 是 `deepen-export.mjs --check` 的薄包装。它用
`spawnSync(process.execPath, [exportScript, file, '--check'])` 起子进程，只读 stderr，
把结果压成一行 `PASS` / `FAIL`。它不复制 schema，也不复制 BOM / JSON / 文件读取的处理，
所以 export 的校验逻辑一改，verify 自动跟上。

由此有三个实际后果：

- verify 拉起的子进程用的是**运行 verify 的那个 Node**（`process.execPath`）。Node 版本不够时，
  verify 同样失败，只是被压成一行 `FAIL`。
- verify 只看「退出码是否为 0」。export 的 1（内容不合法）和 2（读不到文件、schema 加载失败）
  在 verify 里都变成 1，不再区分。
- export 的人类可读信息全部走 stderr；verify 的 `PASS` / `FAIL` 打在 stdout，只有它自己的
  用法错误走 stderr。

选择：要规范化 JSON、要区分「内容错」和「读不到」，用 export；要 CI、提交前自检的一行结论，
用 verify。

## deepen-export.mjs

### 用法

```bash
node scripts/deepen-export.mjs <file.json>
node scripts/deepen-export.mjs <file.json> --check
node scripts/deepen-export.mjs --help
```

### 参数

| 参数 | 必填 | 作用 |
| --- | --- | --- |
| `<file.json>` | 是（`--help` 时不需要） | 要校验的深化指令文件，schema 版本 `archai-deepen/1` |
| `--check` | 否 | 静默闸门：stdout 为空，通过与否只写 stderr |
| `--help` | 否 | 打印用法、参数、退出码与示例后退出 0；优先于其它参数，`--check --help` 也只打印帮助 |

位置参数必须恰好一个。未知的 `--flag`、缺参数、多参数都按用法错误处理，退出 2。

### 行为

- 默认模式：校验通过后，把规范化 JSON 写到 stdout。
- `--check`：stdout 一个字节都不输出（便于 `> /dev/null`），stderr 输出一行
  `✓ <file> 通过（N 个体块 / M 层）`。
- 规范化规则：对象键按 UTF-16 码元排序，**数组保持原序**——`floors` 是建造顺序，排序会改语义。
- 读文件后先去掉 UTF-8 BOM，Windows 记事本另存的文件也能过。
- 未在 schema 声明的字段会被 zod 静默丢弃，不报错。所以 stdout 才是权威副本；反过来说，
  字段名拼错不会失败，只会消失，别拿它当「字段白名单」检查。

### 退出码

| 码 | 含义 |
| --- | --- |
| 0 | 校验通过；或打印了 `--help` |
| 1 | 内容不合法：JSON 语法错误，或不符合 `archai-deepen/1`（逐条 issue 打到 stderr） |
| 2 | 用法错误、读不到文件、schema 加载失败（Node < 22.18） |

## verify-deepen.mjs

### 用法

```bash
node scripts/verify-deepen.mjs <file.json>
```

只要一个文件参数。**没有 `--help`**：任何以 `--` 开头的参数、缺参数、多参数都按用法错误退出 2。

### 行为

- 内部调 `deepen-export.mjs <file.json> --check`。
- 通过：stdout 一行 `PASS <file> 通过（N 个体块 / M 层）`。
- 失败：stdout 一行 `FAIL <file> <原因>`；多处 schema issue 用「；」连接成一行。
- 原因取自 export 的 stderr，`deepen-export:` 前缀和文件名会被剥掉。
- 子进程起不来时输出 `FAIL <file> 无法启动校验器：…`。

### 退出码

| 码 | 含义 |
| --- | --- |
| 0 | PASS |
| 1 | FAIL：JSON 不合法、schema 不符、读不到文件、schema 加载失败、子进程无法启动 |
| 2 | verify 自己的用法错误（缺参数、多参数、任何 flag） |

## 退出码对照

同一个输入，两个脚本给出的退出码并不总是相同，脚本里要按这张表判：

| 情况 | deepen-export | verify-deepen |
| --- | --- | --- |
| 通过 | 0 | 0 |
| `--help` | 0 | 2（不支持） |
| JSON 语法错误 | 1 | 1 |
| 不符合 `archai-deepen/1` | 1 | 1 |
| 读不到文件 | 2 | 1 |
| schema 加载失败（Node 太旧） | 2 | 1 |
| 用法错误 / 未知 flag | 2 | 2 |

## 三条可直接复制的命令

在仓库根目录执行，`node` 需 ≥ 22.18。示例用仓库自带的
`tests/fixtures/deepen-sample.json`（2 个体块 / 4 层）。

1. 静默校验，并看退出码：

```bash
node scripts/deepen-export.mjs tests/fixtures/deepen-sample.json --check; echo "exit=$?"
```

输出（Node 26.12.1 实测）：

```text
✓ tests/fixtures/deepen-sample.json 通过（2 个体块 / 4 层）
exit=0
```

2. 生成键序稳定的规范化副本：

```bash
node scripts/deepen-export.mjs tests/fixtures/deepen-sample.json > /tmp/deepen-normalized.json
```

3. CI 里当闸门用，失败即中断：

```bash
node scripts/verify-deepen.mjs tests/fixtures/deepen-sample.json || exit 1
```

输出：

```text
PASS tests/fixtures/deepen-sample.json 通过（2 个体块 / 4 层）
```
