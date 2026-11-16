# 0006 属性集：按 IFC 习惯命名，不实现 IFC

- **状态**：已接受（2026-11-16，issue #25，BIM 地图 #24）
- **背景**：`rules.json` 里有面积、体积、层数、标高，但混在一起、没有「按类型挂的属性」这一层。防火等级、材质、板厚无处安放，也无法按构件导出给下一环。

## 决定

**四个属性集，名字对齐 IFC 的 `Pset_*` 习惯**（用「像」的名字，下一环的工程师一眼能认，不自创一套）：

| 属性集 | 内容 | 何时出现 |
|---|---|---|
| `Pset_Common` | Name、Type、IfcExportAs、Floors、SourceZone | 总是 |
| `Pset_Geometry` | Width/Depth/Length/Height/BaseElevation/TopElevation/FootprintArea/GrossFloorArea | 有对应几何时 |
| `Pset_FireSafety` | FireRating、Note（地下/半地下按 GB 55037-2022 核对防火分区） | 有防火等级或有负标高时 |
| `Pset_Material` | Name（材质）、Thickness（板厚/墙厚）、Section（柱截面） | 有材质或厚度时 |

**属性值统一 `{ value, unit }`**：单位缺省空串（无量纲）。顶层另有 `units` 声明全局约定（m / m² / 层），读的人不用猜。

**缺失不编造**：没有材质就不放 `Pset_Material`，没有防火等级就不放 `Pset_FireSafety`——**不写「材质未知」这种占位**。

**与 `rules.json` 的分工**：

- `rules.json` 是**项目视角**：总结、逐块、高度顺序、提示、面积口径；
- `properties.json` 是**构件视角**：按 `componentId` 索引，带 Level 引用与 Pset，schema 版本化（`archai-properties/1`）。
- 两者有重叠（尺寸、标高），是故意保留的：一个给读图的人，一个给下一环的程序。

**导出**：`model/properties.json` 进成果包 zip；`rules.propertySets` 只放 schema、units、summary（不进全量，避免 rules 膨胀）。

## 后果

- 字段顺序固定 = 声明顺序，同输入同输出；
- `levelId` / `levelName` 来自 #27 的 Level 实体，没挂 Level 时留空；
- IFC 二进制交换仍不做：这里只做到「字段名与 IFC 对齐」。

## 不做

- 不做 `IfcPropertySet` 的真实序列化（那需要 IFC 本体 + GUID + 关系实体）；
- 不做自定义属性集（现在只有四个固定集）；
- 不做属性值的类型系统（只有 number / string 之分）。
