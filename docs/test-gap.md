# Schema 测试缺口

统计时间：2026-12-06

## 计数

| 统计对象 | 命令 | 数量 |
| --- | --- | --- |
| Schema 文件 | `ls packages/core/src/schemas/*.ts \| wc -l` | 13 |
| 单元测试文件 | `ls tests/unit/*.test.ts 2>/dev/null \| wc -l` | 38 |

## 口径说明

- 仅按**文件名**精确对齐：测试文件名等于 schema 词干，或等于 schema 词干后接语义后缀（`-parity`、`-parse`、`-tools` 等）。
- `deepen-adapter`、`deepen-export`、`deepen-roundtrip` 属于各自独立模块，算作对应模块的测试，**不**算 `deepen.ts` 的覆盖；这是本次唯一的判断口径，表中已单独标注。
- 不判断测试内容是否真正覆盖该 schema 的导出；`tests/unit/schemas.test.ts` 属于汇总测试，不计入任何单个 schema 的匹配。

## 没有对应测试文件的 schema（7 个）

| Schema | 期望的同名测试 | 实际 |
| --- | --- | --- |
| `case.ts` | `case*.test.ts` | 不存在 |
| `common.ts` | `common*.test.ts` | 不存在 |
| `deepen.ts` | `deepen.test.ts` | 不存在（只有 `deepen-adapter` / `deepen-roundtrip` / `deepen-export` 等子模块测试） |
| `deepen-check.ts` | `deepen-check*.test.ts` | 不存在 |
| `enums.ts` | `enums*.test.ts` | 不存在 |
| `project.ts` | `project*.test.ts` | 不存在 |
| `records.ts` | `records*.test.ts` | 不存在 |

## 已有对应测试文件的 schema（6 个）

| Schema | 对应测试 |
| --- | --- |
| `agent.ts` | `agent-parse.test.ts`、`agent-tools.test.ts` |
| `deepen-adapter.ts` | `deepen-adapter.test.ts` |
| `deepen-roundtrip.ts` | `deepen-roundtrip.test.ts` |
| `massing.ts` | `massing-parity.test.ts` |
| `style.ts` | `style-parity.test.ts` |
| `zoning.ts` | `zoning-parity.test.ts` |

13 = 7（缺口）+ 6（已有），与计数一致。
