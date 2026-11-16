# 0005 标高作为实体：改一个 Level，整层跟着动

- **状态**：已接受（2026-11-16，issue #27，BIM 地图 #24）
- **背景**：标高是一串 `baseElev` 数字，每个体块自己记自己的。这等于 Revit 里「不用 Level，每面墙自己填标高数值」——改一层要看住所有块，还容易漏。
- **决定**：
  1. **Level 是独立实体**：`{ id, name, elevation, kind, note }`，存在 `massings.levels` 列里（**不放 rules**——rules 每次重算，Level 会被覆盖）。
  2. **构件用 `levelId` 引用**：`baseElev` 降级为「解析结果」，真正的事实来源是 Level 的 `elevation`。
  3. **自动生成**：旧数据没有 Level 时按 `baseElev` 现推（同标高合并），读出来就能用，**不要求用户重建数据**。
  4. **改 Level 即联动**：`setLevelElevation` 只动引用该 Level 的构件，其他层不动。
- **后果**：
  - `normalizeBlocks` 必须**保留 `levelId`**——丢了它，改 Level 时块会被当成「没挂过」重挂到新 Level 上，联动就失效了（这个 bug 在实现时踩到过）。
  - `rules.levels` 与 `rules.levelBasisNote` 输出到导出物；OBJ / 轴测从解析后的 `baseElev` 出，所以改 Level 之后导出的几何跟着变。
  - 旧的 `baseElev` 仍可单独给（不挂 Level），此时 `levelId` 留空——不假装挂上了。
- **不做**：
  - 不做 Level 的增删 UI（现在自动生成，够用）；
  - 不做「构件跨 Level 复制」；
  - 不做多层建筑的标准层概念（Revit 的典型标高 + 重复楼层）。
