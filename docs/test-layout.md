# 测试目录与分层说明

统计口径：只执行 `ls tests/` 与 `ls tests/api tests/unit`，统计日期 2026-12-06。`fixtures/`、`helpers/` 仅确认存在，未展开计数。

## 目录结构

```text
tests/
├── api/        21 个 *.test.ts
├── unit/       37 个 *.test.ts
├── fixtures/   共用测试数据（未展开计数）
├── helpers/    共用测试辅助（未展开计数）
└── setup.ts    全局测试初始化（1 个文件）
```

`tests/` 根目录共 5 项：4 个目录 + `setup.ts`。测试文件合计 58 个（api 21 + unit 37）。

## 各目录文件数

| 目录 | 文件数 | 内容概况 |
| --- | --- | --- |
| `tests/api` | 21 | 11 个 `*-e2e.test.ts`，其余为 controller / service / repository / 异常信封 / 迁移类测试 |
| `tests/unit` | 37 | 16 个 `*-parity.test.ts`，其余为 schema、阶段状态、agent 解析、deepen、lora、网络守卫、docs 体检等纯逻辑测试 |
| `tests/`（根） | 1 | 仅 `setup.ts`；`fixtures/`、`helpers/` 为支撑目录，不含 `*.test.ts` |

## 分层方式

1. **`tests/api` 是接口 / 集成层**。21 个文件里 11 个以 `-e2e` 结尾（agent、case、image-debate、localhost-guard、massing、meta-static、package、project、style-memo、three-modules、zoning），走完整请求链路；另外 10 个聚焦入口附近的基础设施（backcheck-controller、ai-service、project-repository、api-exception-filter、error-envelope、db-migration、meta、agent-arithmetic、agent-executor、image-dedupe）。
2. **`tests/unit` 是纯逻辑单元层**。最大特征是 16 个 `*-parity.test.ts`（area-budget、classifier、crawler、export、facade、hints、images、levels、massing、net-guard、plan-site-program、properties、section、style、version、zoning），用于与参考实现逐项对齐；其余 21 个覆盖 schema、stages / stage-status、agent 解析与工具描述、deepen 往返与导出、lora 数据集 / 推理请求、迁移覆盖率、源码完整性、docs 体检等不依赖 HTTP 的逻辑。
3. **公共支撑横跨两层**。`fixtures/` 提供固定输入数据，`helpers/` 提供测试辅助函数，`setup.ts` 承担全局初始化，均不直接承载用例。

按此约定，新增端到端链路用例应放 `tests/api` 并以 `-e2e` 命名；纯函数、契约、与参考实现对齐的用例放 `tests/unit`，其中 parity 类沿用 `*-parity.test.ts` 命名。
