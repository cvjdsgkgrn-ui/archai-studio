# 数据库结构

SQLite（better-sqlite3）+ Drizzle。库版本 `SCHEMA_VERSION = 2`（`packages/api/src/db/open.ts`）。

两个来源必须逐列对齐：

- `packages/api/src/db/schema.ts`：程序侧的 Drizzle 表声明，代码读写以它为准。
- `packages/api/src/db/open.ts`：真实建库 DDL。全新库先建 v1 层（`createLegacyV1`），再用 `migrateV2` 建 v2 表、补列、建索引，最后写 `PRAGMA user_version = 2`。

本文档描述的是两者合并后的最终形态：**12 张表、124 列、6 个索引、12 条外键**。字段顺序按 `schema.ts` 的声明顺序。

但实际库里的**物理列顺序**不是这个顺序：v1 老表是「建表时的列 + 迁移追加的列」，追加列落在末尾。实测有 9 张表不一致——`projects`、`cases`、`debates`、`zonings`、`assets`、`images`、`project_attachments`、`memoranda`、`massings`。写 SQL 时不要依赖列位置，按列名来；`INSERT` 也别省列名。

约定：类型列写 SQLite 存储类型（`TEXT` / `INTEGER` / `REAL`）；默认值列写「—」表示无默认值（该列可为 NULL 或由写入方提供）；外键在「约束」列标出，并在表下单独列出。

## 总览

| 表名 | 代码常量 | 列数 | 索引 |
| --- | --- | --- | --- |
| `projects` | `projects` | 9 | 仅主键 |
| `cases` | `cases` | 14 | `idx_cases_project` |
| `debates` | `debates` | 9 | `idx_debates_project` |
| `zonings` | `zonings` | 14 | `idx_zonings_project` |
| `thought_chains` | `thoughtChains` | 5 | 仅主键 |
| `assets` | `assets` | 9 | 仅主键 |
| `images` | `images` | 22 | `idx_images_case` |
| `project_attachments` | `attachments` | 11 | 仅主键 |
| `memoranda` | `memoranda` | 6 | 仅主键 |
| `massings` | `massings` | 9 | `idx_massings_project` |
| `styles` | `styles` | 7 | 仅主键 |
| `chain_entries` | `chainEntries` | 9 | `idx_chain_project` |

所有表的 `id` 都是 `INTEGER PRIMARY KEY AUTOINCREMENT`（SQLite 的 rowid 别名），Drizzle 侧为 `integer('id').primaryKey({ autoIncrement: true })`。

## projects — 项目

全部产物的根。删项目靠外键级联清掉下游表。

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `name` | TEXT | — | NOT NULL |
| `brief` | TEXT | `''` | |
| `site` | TEXT | `''` | |
| `site_data` | TEXT | `'{}'` | JSON 文本（v2 补列） |
| `status` | TEXT | `'active'` | v2 补列 |
| `archived` | INTEGER | `0` | 0/1 当布尔用，v2 补列 |
| `created_at` | TEXT | `(datetime('now'))` | v1 原有列 |
| `updated_at` | TEXT | — | v2 补列，迁移时用 `COALESCE(updated_at, created_at, now)` 回填 |

索引：无（仅主键）。
外键：无（本表是被引用的父表）。

## cases — 案例

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，可空 |
| `url` | TEXT | `''` | |
| `title` | TEXT | — | NOT NULL |
| `source` | TEXT | `''` | |
| `content` | TEXT | `''` | |
| `external_meta` | TEXT | `'{}'` | JSON 文本 |
| `tags` | TEXT | `'[]'` | JSON 数组文本 |
| `category_shape` | TEXT | `''` | |
| `category_function` | TEXT | `''` | |
| `note` | TEXT | `''` | v2 补列 |
| `fetched_at` | TEXT | — | v2 补列，迁移时回填 `created_at` |
| `sort` | INTEGER | `0` | v2 补列 |
| `created_at` | TEXT | `(datetime('now'))` | |

索引：`idx_cases_project` on `(project_id, id)`。
外键：`project_id` → `projects.id`（CASCADE）。

## debates — 方案推演

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，可空 |
| `case_ids` | TEXT | `'[]'` | JSON 数组文本，存 `cases.id`，**无外键约束**（软引用） |
| `direction` | TEXT | `''` | |
| `draft` | TEXT | `'[]'` | v1 遗留列：旧版存整轮对话，v2 不再写入，列保留 |
| `resolution` | TEXT | `''` | |
| `confidence` | REAL | `0` | v2 补列 |
| `model` | TEXT | `''` | v2 补列 |
| `created_at` | TEXT | `(datetime('now'))` | |

索引：`idx_debates_project` on `(project_id, id)`。
外键：`project_id` → `projects.id`（CASCADE）。

## zonings — 用地分区

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，可空 |
| `name` | TEXT | `''` | |
| `analysis` | TEXT | `''` | |
| `zones` | TEXT | `'[]'` | JSON 数组文本 |
| `svg` | TEXT | `''` | |
| `strategy` | TEXT | `'rule'` | v2 补列 |
| `site_w` | REAL | `0` | v2 补列 |
| `site_d` | REAL | `0` | v2 补列 |
| `site_area` | REAL | `0` | v2 补列 |
| `revision` | INTEGER | `1` | v2 补列 |
| `site_data` | TEXT | `'{}'` | JSON 文本，v2 补列 |
| `created_at` | TEXT | `(datetime('now'))` | |
| `updated_at` | TEXT | — | v2 补列，迁移时回填 `created_at` |

索引：`idx_zonings_project` on `(project_id, id)`。
外键：`project_id` → `projects.id`（CASCADE）。

## thought_chains — 思维链（v1 遗留表）

v2 已把内容迁进 `chain_entries`，本表只为「老库能开」保留，不再写入。

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，可空 |
| `title` | TEXT | `''` | |
| `entry` | TEXT | `'[]'` | JSON 数组文本，单个数组存整条链 |
| `updated_at` | TEXT | `(datetime('now'))` | 注意：是 `updated_at`，不是 `created_at` |

索引：无（仅主键）。
外键：`project_id` → `projects.id`（CASCADE）。

## assets — 素材

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，可空 |
| `name` | TEXT | — | NOT NULL |
| `kind` | TEXT | `'image'` | |
| `path` | TEXT | `''` | |
| `url` | TEXT | `''` | v2 补列 |
| `note` | TEXT | `''` | |
| `tags` | TEXT | `'[]'` | JSON 数组文本，v2 补列 |
| `created_at` | TEXT | `(datetime('now'))` | |

索引：无（仅主键）。
外键：`project_id` → `projects.id`（CASCADE）。

## images — 案例配图

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `case_id` | INTEGER | — | **FK → `cases.id`，ON DELETE CASCADE**，可空 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，可空 |
| `url` | TEXT | — | NOT NULL |
| `file` | TEXT | `''` | |
| `fingerprint` | TEXT | `''` | |
| `alt` | TEXT | `''` | |
| `context` | TEXT | `''` | |
| `auto_tags` | TEXT | `'[]'` | JSON 数组文本 |
| `group_type` | TEXT | `'未归类'` | **中文默认值**，与旧库一致，不可改成英文枚举 |
| `group_source` | TEXT | `'auto'` | v2 补列 |
| `group_reason` | TEXT | `''` | v2 补列 |
| `group_history` | TEXT | `'[]'` | JSON 数组文本，v2 补列 |
| `sort` | INTEGER | `0` | |
| `width` | INTEGER | `0` | |
| `height` | INTEGER | `0` | |
| `cache_path` | TEXT | `''` | v2 补列 |
| `mime` | TEXT | `''` | v2 补列 |
| `bytes` | INTEGER | `0` | v2 补列 |
| `fetched_at` | TEXT | — | v2 补列 |
| `status` | TEXT | `'remote'` | v2 补列 |
| `created_at` | TEXT | `(datetime('now'))` | |

索引：`idx_images_case` on `(case_id, sort)`。
外键：`case_id` → `cases.id`（CASCADE）；`project_id` → `projects.id`（CASCADE）。

## project_attachments — 项目附件

表名是复数前缀，Drizzle 常量叫 `attachments`，两者指同一张表。

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，可空 |
| `name` | TEXT | — | NOT NULL |
| `kind` | TEXT | `'file'` | |
| `url` | TEXT | `''` | |
| `file` | TEXT | `''` | |
| `size` | INTEGER | `0` | |
| `mime` | TEXT | `''` | v2 补列 |
| `sha256` | TEXT | `''` | v2 补列 |
| `note` | TEXT | `''` | |
| `created_at` | TEXT | `(datetime('now'))` | |

索引：无（仅主键）。
外键：`project_id` → `projects.id`（CASCADE）。

## memoranda — 备忘录

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，可空 |
| `role` | TEXT | `'user'` | |
| `content` | TEXT | `''` | |
| `pinned` | INTEGER | `0` | 0/1 当布尔用，v2 补列 |
| `created_at` | TEXT | `(datetime('now'))` | |

索引：无（仅主键）。
外键：`project_id` → `projects.id`（CASCADE）。

## massings — 体块

`project_id` 是唯一一处 **NOT NULL 的外键**（与 `styles`、`chain_entries` 相同），三张 v2 新表都要求项目必填。

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，**NOT NULL** |
| `zoning_id` | INTEGER | — | 指向 `zonings.id`，**无外键约束**（软引用） |
| `name` | TEXT | `''` | |
| `blocks` | TEXT | `'[]'` | JSON 数组文本 |
| `rules` | TEXT | `'{}'` | JSON 文本，每次重算会覆盖 |
| `levels` | TEXT | `'[]'` | JSON 数组文本，v2 补列；标高实体单独存，避免被 `rules` 重算覆盖 |
| `created_at` | TEXT | `''` | **默认空串，不是 `datetime('now')`**，由写入方提供 |
| `updated_at` | TEXT | `''` | **默认空串** |

索引：`idx_massings_project` on `(project_id, id)`。
外键：`project_id` → `projects.id`（CASCADE）。

## styles — 风格

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，**NOT NULL** |
| `dims` | TEXT | `'[]'` | JSON 数组文本 |
| `leading` | TEXT | `'[]'` | JSON 数组文本 |
| `suggestion` | TEXT | `''` | |
| `mode` | TEXT | `'rule'` | |
| `created_at` | TEXT | `''` | **默认空串，不是 `datetime('now')`** |

索引：无（仅主键）。
外键：`project_id` → `projects.id`（CASCADE）。

## chain_entries — 思维链条目

v1 的 `thought_chains.entry` 搬到这里的行，迁移时按 `entry.type` 映射成 `kind`（`task→brief`、`case/classify→case`、`debate→debate`、`zoning/sketch→zoning`、`style→style`、`model→model`、其余 `note`），`seq` 从 1 开始。

| 字段 | 类型 | 默认值 | 约束 / 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | — | 主键，自增 |
| `project_id` | INTEGER | — | **FK → `projects.id`，ON DELETE CASCADE**，**NOT NULL** |
| `seq` | INTEGER | `0` | 同一项目内的排序 |
| `kind` | TEXT | `'note'` | |
| `title` | TEXT | `''` | |
| `body` | TEXT | `''` | |
| `ref_type` | TEXT | `''` | 与 `ref_id` 成对，决定 `ref_id` 指向哪张表 |
| `ref_id` | INTEGER | — | **无外键约束**（多态软引用），可空 |
| `created_at` | TEXT | `''` | **默认空串，不是 `datetime('now')`**；迁移时取 `entry.ts` 或旧链 `updated_at` |

索引：`idx_chain_project` on `(project_id, seq)`。
外键：`project_id` → `projects.id`（CASCADE）。

## 索引总表

6 个，全部是复合索引，全部由 `open.ts` 的 `migrateV2` 用 `CREATE INDEX IF NOT EXISTS` 建出（`schema.ts` 里同步声明，保证 Drizzle 侧元数据一致）。

| 索引名 | 表 | 列 |
| --- | --- | --- |
| `idx_cases_project` | `cases` | `(project_id, id)` |
| `idx_debates_project` | `debates` | `(project_id, id)` |
| `idx_zonings_project` | `zonings` | `(project_id, id)` |
| `idx_images_case` | `images` | `(case_id, sort)` |
| `idx_massings_project` | `massings` | `(project_id, id)` |
| `idx_chain_project` | `chain_entries` | `(project_id, seq)` |

没有单列索引、没有 UNIQUE 索引、没有部分索引。

## 外键总表

12 条，全部写在建表 DDL 里，且全部是 `ON DELETE CASCADE`；没有 `ON UPDATE` 子句、没有 `SET NULL`。

| 表 | 字段 | 指向 | 可空 |
| --- | --- | --- | --- |
| `cases` | `project_id` | `projects.id` | 是 |
| `debates` | `project_id` | `projects.id` | 是 |
| `zonings` | `project_id` | `projects.id` | 是 |
| `thought_chains` | `project_id` | `projects.id` | 是 |
| `assets` | `project_id` | `projects.id` | 是 |
| `images` | `case_id` | `cases.id` | 是 |
| `images` | `project_id` | `projects.id` | 是 |
| `project_attachments` | `project_id` | `projects.id` | 是 |
| `memoranda` | `project_id` | `projects.id` | 是 |
| `massings` | `project_id` | `projects.id` | 否（NOT NULL） |
| `styles` | `project_id` | `projects.id` | 否（NOT NULL） |
| `chain_entries` | `project_id` | `projects.id` | 否（NOT NULL） |

级联生效的前提是连接上开了 `PRAGMA foreign_keys = ON`——`openDatabase()` 每次都设，单独用别的客户端打开库时要自己开。

**有 3 个「像外键但没有外键」的关联字段**，读代码时容易误判，改数据时也不会被级联清掉：

- `debates.case_ids` → `cases.id`，存在 JSON 数组里。
- `massings.zoning_id` → `zonings.id`，单列但没写 `REFERENCES`。
- `chain_entries.ref_id` → 由同行的 `ref_type` 决定指向哪张表。

## 默认值的两个坑

1. **`created_at` 的默认值不统一**：v1 就有的表是 `DEFAULT (datetime('now'))`；v2 新建的 `massings` / `styles` / `chain_entries` 是 `DEFAULT ''`。这三张表插入时不显式给时间，库里就是空字符串，不是时间戳。
2. **`images.group_type` 默认值是中文 `'未归类'`**，不是英文枚举。改成 `'ungrouped'` 会让老数据对不上，属于破坏性变更。

变体：`projects.updated_at`、`zonings.updated_at`、`cases.fetched_at`、`images.fetched_at` 四列在 DDL 里没有默认值，靠迁移语句回填（`updated_at` 回填 `created_at`，`fetched_at` 回填 `created_at`）；新建行需要写入方自己给值。

## 文本列的 JSON 约定

下列列在库里都是 `TEXT`，值是 JSON 字符串，**没有改成 SQLite 的 JSON 类型**（改类型要重建表，风险大于收益）。读写这两侧都要自己 `JSON.parse` / `JSON.stringify`，空值约定是 `'[]'` 或 `'{}'`：

`projects.site_data`、`cases.external_meta`、`cases.tags`、`debates.case_ids`、`debates.draft`、`zonings.zones`、`zonings.site_data`、`thought_chains.entry`、`assets.tags`、`images.auto_tags`、`images.group_history`、`massings.blocks`、`massings.rules`、`massings.levels`、`styles.dims`、`styles.leading`。

## v2 补列清单

老库（v1）里没有这些列，由 `migrateV2` 逐列 `ensureColumn`（先 `PRAGMA table_info` 查，再 `ALTER TABLE ADD COLUMN`）。全新库也走同一条路径，所以建库只有一种形态。

| 表 | 补的列 |
| --- | --- |
| `projects` | `site_data`、`status`、`archived`、`updated_at` |
| `cases` | `note`、`fetched_at`、`sort` |
| `debates` | `confidence`、`model` |
| `zonings` | `strategy`、`site_w`、`site_d`、`site_area`、`revision`、`site_data`、`updated_at` |
| `images` | `cache_path`、`mime`、`bytes`、`fetched_at`、`status`、`group_source`、`group_reason`、`group_history` |
| `assets` | `url`、`tags` |
| `project_attachments` | `mime`、`sha256` |
| `memoranda` | `pinned` |
| `massings` | 整表新建，`levels` 随后补 |
| `styles` | 整表新建，无补列 |
| `chain_entries` | 整表新建，无补列 |

`ALTER TABLE ADD COLUMN` 不允许加 NOT NULL 且无默认值的列，所以补的列全部可空或带默认值——这也是三张 v2 新表把 `project_id` 定为 NOT NULL 的原因（它们走 `CREATE TABLE` 而不是补列）。
