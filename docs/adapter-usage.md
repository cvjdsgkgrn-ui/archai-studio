# 深化适配器用法：`fromPythonShape` 什么时候调、吃谁、喂谁

`fromPythonShape`（`packages/core/src/schemas/deepen-adapter.ts`）只做一件事：把 bridge（Python）的 `archai-deepen/1` 原始产物转成本项目的 `DeepenInstruction` 契约。字段怎么映射、丢了什么，见 `docs/deepen-adapter.md`；本文只讲调用位置。

## 调用时机

- **只在跨语言边界那一步**：手里是 Python 侧的产物（`levels[] + 平铺 components[]`，靠 `levelId` / `source.blockId` 外键关联），而下游要的是 TS 契约（`blocks → floors → components` 三层嵌套）。
- 典型链条：调 MCP 工具 `archai_deepen` 拿到 JSON 字符串 → `JSON.parse` → `fromPythonShape` → 契约对象落盘或直接交给下游。
- **不要重复调用**：已经符合契约的 JSON 再进一次会因缺 `levels` / `components` 直接抛错；它也不是幂等清洗器。
- **不是几何来源**：适配器不重算任何尺寸，只换容器与键名。需要宽深高、原点、板厚的，回 massing / bridge 侧取。
- Python 侧自己的出口（`export.py` 导 DXF/IFC、`render_markdown` 出作业单、`verify.py` 回校）直接吃 bridge 原生 doc，**不经过**这个适配器。

## 入参来自哪里

- 生产函数：`bridge/archai_bridge/deepen.py` 的 `project(geo)`，`geo` 来自 `bridge/archai_bridge/source.py` 的 `load_project(project_id)`。
- 对外入口：`bridge/archai_bridge/mcp_server.py` 的 MCP 工具 `archai_deepen(project_id, with_markdown=False)`，返回 `json.dumps(project(load_project(project_id)))`。
- **坑**：`with_markdown=True` 时返回的不是纯 JSON——JSON 之后还会追加 `\n\n---\n\n` 和 Markdown 作业单，`JSON.parse` 会失败。要么保持默认 `False`，要么按第一个 `\n\n---\n\n` 截断再解析。
- 参数按 `unknown` 处理，不要先 `as` 成 bridge 类型：校验发生在运行时，断言只会把编译错误推迟成线上抛错。

## 输出能直接喂给谁

返回的是已过一遍 `DeepenInstructionSchema.parse` 的对象，下面这些都能直接接：

| 消费者 | 入口 | 用途 |
|---|---|---|
| `DeepenInstructionSchema` | `packages/core/src/schemas/deepen.ts` | 再 parse 一次幂等，可用于兜底校验 |
| `roundtrip()` | `packages/core/src/schemas/deepen-roundtrip.ts` | 键序稳定的字符串，做快照 / 缓存键 / 幂等比对 |
| `checkComponentIds()` | `packages/core/src/schemas/deepen-check.ts` | 构件 id 全指令唯一性校核，返回重复 id |
| `deepen-export` CLI | `node scripts/deepen-export.mjs <file.json>` | 校验并输出规范化 JSON；加 `--check` 是静默闸门（退出码 0/1/2）。需 Node ≥ 22.18，它直接 import `.ts` |
| 外部建模读端 | SketchUp / Rhino / Revit | 契约即 `archai-deepen/1`；对应的 JSON Schema 由 `scripts/deepen-schema-export.mjs` 导出 |

不能直接喂给：`export.py`、`verify.py`、`render_markdown()`——它们要的是 bridge 原生 doc（带几何）；也不能回喂 massing 几何模块（契约里没有尺寸）。

注意 `packages/core/src/index.ts` 只 re-export 了 `deepen.js`，包入口拿不到适配器，只能走模块深层路径导入。

## 示例

```ts
import { readFile, writeFile } from 'node:fs/promises';
import { fromPythonShape } from './packages/core/dist/schemas/deepen-adapter.js';
const bridge = JSON.parse(await readFile('deepen.json', 'utf8')); // archai_deepen 的默认输出（with_markdown=False）
const instruction = fromPythonShape(bridge); // 缺字段抛中文错误，不补默认值
await writeFile('deepen-instruction.json', JSON.stringify(instruction, null, 2)); // 已过一遍 DeepenInstructionSchema
```
