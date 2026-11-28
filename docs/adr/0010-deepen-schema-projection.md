# 0010 深化 schema 与现有模型：派生视图，不是第二套模型

- **状态**：已接受（2026-11-17，issue #38，地图 #35）
- **背景**：体块之后的深化要交给建模软件（SketchUp / AutoCAD / Rhino / Revit）。这些软件有自己的习惯：字段叫 `width` / `depth`，坐标系 Z 轴向上，长度常用毫米。archai 这边已经有一套语义模型：构件类型（`components.mjs`）、属性集（`properties.mjs`）、Level 实体（`levelstore.mjs`），字段是 `mW` / `mD` / `baseElev`。

  按软件习惯另起一套，读起来最顺；但它会和现有模型并存，同一个构件两个名字，回校时还要翻译一层——翻译层本身就是新的漂移点。

## 决定

**深化 schema 是现有语义模型的派生视图，不是第二套模型。** `components` / `properties` / `levels` 是唯一真源；回校的「期望值」由 archai 算出来，不由 schema 反过来定义。

配套的四条：

1. **一份主 schema + 三个导出投影**（DXF / `.3dm` / IFC）。SketchUp 是执行目标，不是第四份 schema。投影只做「字段子集 + 容器映射」，不新增语义。主 schema 里**没有任何软件特有字段**。
2. **单位分层**：schema 长度用毫米，archai 内部保持米，换算只在投影层做一次；面积用 m²、不跟着长度改成 mm²。**不改 OBJ 的米制约定、不改数据库、不做数据迁移。**
3. **轴序分层**：schema 用 Z-up（与四个目标一致），OBJ 保持原有 `+y` 向上，投影回 OBJ 时才转。
4. **稳定 id 由 archai 确定性派生**：`<blockId>.<type>[.<层号>]`，层号从 0 起、与 `floorsOf()` 的 `index` 对齐。不用一次性 UUID，不让建模软件发 id。

## 后果

- schema 的字段名要能被三个外来消费者读懂，所以用完整的 `width` / `depth` / `heightZ` / `elevation`，投影层负责与内部的 `mW` / `mD` / `baseElev` 互转。**这层互转必须有测试盯住**，否则两边会静默漂移。
- `heightZ` 这个名字是实测逼出来的：SketchUp 的 `Geom::BoundingBox#height` 是 **Y 轴**，建筑语义的「高」是 Z。字段名不自带轴，读回会把进深当楼高，而且不报错。
- 深化产物落在成果包里的 `model/deepen.json` 与 `model/deepen.md`，**不改 `properties.json`、不升它的版本号**（已发布的 `archai-properties/1` 契约不动）。
- 深化产物**不进 SQLite**：点按钮现算，与 `properties.json` 一致。代价是「这一轮下发过什么」只在文件里，回校报告要自己关联。
- 只有三个字段强制在四个容器上都活下来：**构件 id、类型、Level 引用**。其余允许在 DXF 上丢——DXF 是图形载体，不该靠 XDATA 背语义。

## 不做

- 不做 IFC 二进制序列化（IFC 子集是文本 STEP，属导出票）。
- 不在 schema 里表达墙、柱——ADR-0004 已定没有输入就不凭空造几何。
- 不做跨轮次的增量更新协议：骨架已经够（确定性 id），但增量语义留给将来的票。
- 不把深化产物写进数据库。
