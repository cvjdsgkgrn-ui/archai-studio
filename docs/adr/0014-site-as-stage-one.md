# ADR-0014 · 场地升为第 1 阶段（阶段序号改为 10 个）

- 状态：采纳（2026-12-14）
- 相关：`packages/core/src/stages.ts`（STAGES 唯一来源）；`demo-minimal` 11 号合成样张

## 背景

场地（Site）原本挂在侧栏「设计工具」下、没有阶段序号、不参与完成度。
但分区 / 体块 / 结构都共用同一份 `Site`（边界、图框、指北针、底图、地形）；
任务书里的基地尺寸也只是对同一块地的文字描述。真正「先画地」再「写任务书」更顺。

## 决定

- `STAGES` 第 1 位 = `site`（场地），第 2 位 = `brief`（任务书），其余 8 个阶段序号 +1；
  阶段总数 9 → 10（deepen 从 9 → 10）。
- `stageDone` / `computeStageDone` 增加 `site: sites_with_boundary > 0`；
  `counts()` 的 SQL 增加 `sites_with_boundary` 计数（`sites.boundary` 非空且不是 `[]`）。
- 删除「设计工具」这一层级：`DESIGN_TOOLS` 置空、StageNav 的「设计工具」区块删除、
  `ProjectView` 的 `STAGE_VIEWS` 加 `site: SiteStage`。
- 原 `packages/web/src/lib/design-tools.ts` 保留导出（空数组），避免未读代码的引用断掉。

## 后果

- 旧的 9 阶段测试（stages-nine / schemas / project-repository / StageNav / ProjectView）全部按 10 阶段口径更新。
- 阶段进度分母 9 → 10：`9 / 10`。
- 「场地」不再标 `TOOL · SITE`，而是 `STAGE 01 · SITE`。

## 迁移

- 无数据迁移：`sites` 表、stageDone 的 site key 都是新增读取，旧库不受影响。
- 路由 `#/p/3/site` 不变（阶段 key 仍是 site）。
