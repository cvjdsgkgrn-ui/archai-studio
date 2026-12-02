# 零依赖导出：DXF / .3dm / IFC 子集能写到哪一步

- 日期：2026-11-17
- 对应 issue：[#37 零依赖导出：DXF / .3dm / IFC 子集能写到哪一步](https://github.com/cvjdsgkgrn-ui/archai-studio/issues/37)（地图 [#35 深化与驱动](https://github.com/cvjdsgkgrn-ui/archai-studio/issues/35)）
- 本票 blocking [#38 指令 schema 对齐](https://github.com/cvjdsgkgrn-ui/archai-studio/issues/38) 与 [#44 实测一轮](https://github.com/cvjdsgkgrn-ui/archai-studio/issues/44)
- 本文只做调研，**不含实现代码**。所有命令输出均为本机实测：macOS 15.8.1 arm64 / Node v22.23.4 / Python 3.14.10 / ezdxf 1.4.5 / ifcopenshell 0.9.0.post1 / rhino3dm 8.35.0

## 一句话结论

**三种文件都能生成，但「零依赖」在三种格式里代价完全不同：**

| 格式 | 零依赖能写到哪一步 | 谁做验收 | 判决 |
|---|---|---|---|
| **DXF** | 全零依赖。R2000(AC1015) 纯 Node 手写，ezdxf 读回 audit 0 错、量的尺寸 = 设计尺寸 | ezdxf（无 GUI） | **能做**，无第三方进仓 |
| **.3dm** | 不能。二进制 openNURBS 归档，无文本子集。rhino3dm 不需 Rhino 许可，但是 pip/npm 依赖 | rhino3dm 自校（同源）+ 人开 Rhino | **有条件能做**，只进 bridge/ |
| **IFC 子集** | 全零依赖。IFC4 STEP 是纯文本，实测 36 条实例最小文件通过 IfcOpenShell 校验 | IfcOpenShell（无 GUI，有退出码） | **能做**，但三个硬坑不能踩（§3.2） |

体积口径（本机实测）：2 个体块的 R12 DXF **1999 B**、同几何 R2000 **14976 B**、单构件单层最小 IFC4 **2146 B**、1 个 mesh 的 .3dm **8432 B**。

---

## 1. DXF

### 1.1 最小可用子集

**实测 1：R12 只需 ENTITIES 一个 section。**

[ezdxf《DXF File Structure》](https://ezdxf.readthedocs.io/en/stable/dxfinternals/filestructure.html) 写明 "DXF R12 (AC1009) and prior requires just the ENTITIES section" 并给出 5 行最小文件。本机照写、读回：

```
$ python -c "import ezdxf; d=ezdxf.readfile('min_r12.dxf'); print(d.dxfversion, len(d.audit().errors))"
AC1009 0
```

同一文档写明 **R13/R14 及以后要求 HEADER + CLASSES + TABLES + ENTITIES + OBJECTS 五节，TABLES 里 LAYER/STYLE/APPID/DIMSTYLE/BLOCK_RECORDS 都要有最小条目**。实测只有 HEADER（$ACADVER + $HANDSEED）+ENTITIES 的 AC1015 文件 ezdxf 也能读、audit 0 错，但**这是宽容读取不是标准允许**，不能当「R2000 可以偷懒」的依据。

**实测 2：R12 没有 LWPOLYLINE。**

```
R12    lwpolyline FAIL: LWPOLYLINE requires DXF R2000
R12    polyline   OK
R12    3dface     OK
R12    solid      OK
R12    text       OK
R12    mesh       FAIL: MESH requires DXF R2000
R2000  lwpolyline OK / polyline OK / 3dface OK / solid OK / text OK / mesh OK
```

**「R12 + LWPOLYLINE」是自相矛盾的组合。** #37 把两者并列表述，这一条要收紧：选 R12 只能用 heavyweight POLYLINE；要 LWPOLYLINE 必须 R2000 起。

**实测 3：$INSUNITS 在 R12 里根本不会被写出。**

ezdxf 源码 `sections/headervars.py` 里 $INSUNITS 的 `mindxf=AC1015`，`document.py:305` 检测到 R12 直接 warn：

```
Drawing units ($INSUNITS) are not exported for DXF R12.
```

实测写 R12 后 grep $INSUNITS 无匹配；同代码写 R2000，$INSUNITS 在文件第 862 行。**选 R12 就等于放弃单位声明，只能靠「这个文件的数字都是米」的口头约定——而这正是下一环最容易出错的地方。**

**结论：选 AC1015（R2000）。** 理由不是「更新更好」，是三条实测硬约束：$INSUNITS 要能读到（R12 写不出）、LWPOLYLINE 要能用（R12 没有）、R2000 的样板开销只在 HEADER/TABLES/OBJECTS 共约 9 KB 量级（实测同几何 R12 5645 B vs R2000 14976 B），对图纸没有意义。

### 1.2 3DFACE vs LWPOLYLINE+挤出：量出来等不等于真实尺寸

这是本票最需要实证的一条。两种都试了，结论**不是「哪个更好」，而是「哪种能表达三维、哪种只能表达平面」**。

**实测：3DFACE 六面表达 10 × 8 × 3 m 体块**

```
audit errors: 0 fixes: 0
3DFACE count: 6  LWPOLYLINE count: 1
3DFACE bbox: x 0.000..10.000  y 0.000..8.000  z 0.000..3.000
  measured W=10.000 D=8.000 H=3.000
```

再量对角线（这一步区分「顶点对」与「尺寸对」）：

```
top face corners: [(0,0,3),(0,8,3),(10,8,3),(10,0,3)]
top-face diagonal (expected sqrt(10^2+8^2)=12.806248): 12.806248
```

**实测：LWPOLYLINE + 挤出（elevation + thickness）**

```
LWPOLYLINE elevation: 0 thickness: 3.0 closed: True
vertices: [(0,0,0),(10,0,0),(10,8,0),(0,8,0)]
footprint area (shoelace, m2): 80.0
extruded volume if thickness used (m3): 240.0
```

**关键差异（实测得出，非推断）：**

- 3DFACE 四角带 **WCS 三维坐标**（[Autodesk DXF 参考 · 3DFACE](https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-DXF/files/GUID-747865D5-51F0-45F2-BEFE-9572DBC5B151.htm)：group code 10/20/30 … 13/23/33，每角 x/y/z 齐全）。顶面、底面、四侧面**在文件里都有真实坐标**，任何软件读出顶点就能算真实宽度、进深、层高、对角线。
- LWPOLYLINE 顶点**只有 (x, y)**（[Autodesk DXF 参考 · LWPOLYLINE](https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-DXF/files/GUID-748FC305-F3F2-4F74-825A-61F04D757A50.htm)：10/20 是 "Vertex coordinates (in OCS)"，Z 由 38 Elevation 单独决定，顶面靠 39 Thickness 推断）。**顶面顶点坐标不在文件里**，只能由两个标量反推。实测读回只能量出 2D 边长 `[10.0, 8.0, 10.0, 8.0]`。

| | 3DFACE | LWPOLYLINE+挤出 |
|---|---|---|
| 文件里有 3D 顶点 | 有 | 无（只有 elevation + thickness） |
| 量宽度/进深 | 直接 | 直接 |
| 量层高 | 直接（z 差） | 靠 thickness 属性，不是几何 |
| 量对角线/斜边 | 直接 | 量不了 |
| 是否实体 | 6 张零厚度的面 | 同理 |
| 下游做布尔/求交 | 不能 | 不能 |

**两边都不是「实体」。** DXF 里唯一的真实体是 3DSOLID，而它带 ACIS 私有数据（[Autodesk DXF 参考 · 3DSOLID](https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-DXF/files/GUID-19AB1C40-0BE0-4F32-BCAB-04B37044A0D3.htm)：group code 1/3 是 "Proprietary data"，即 SAT/SAB 块）。**零依赖写不出 ACIS**——这是 DXF 路线的硬边界。

**原建议：3DFACE 表达体块，LWPOLYLINE 只画平面轮廓/标注。**

体块要能被量出真实三维尺寸，只有 3DFACE 的顶点带 z；LWPOLYLINE 的 thickness 是「视觉挤出」，
量出来是属性值不是几何值，且退回 R12 时直接不可用。

### 1.2b 2026-12-02 决定：DXF 改为 2D 平面

**结论：DXF 只出 2D 平面（闭合 LWPOLYLINE，z 恒 0，按「类型-楼层」分图层）；
三维体量只走 .3dm（Brep）与 IFC（ExtrudedAreaSolid），DXF 不再写 3DFACE。**

改口的理由不是上面那张表错了，而是那张表恰好证明了 3DFACE 的局限：
「是否实体：6 张零厚度的面」「下游做布尔/求交：不能」。既然 DXF 装着三维也做不了
三维该做的事，那就该老老实实只做平面图——那才是 CAD 里真正要 DXF 的场景（深化、标注、出图）。
让 IFC 和 .3dm 各自负责擅长的那部分，比在两个格式里都做半套好。

**实测记录（ezdxf 1.4.5 审计）：**

| 项 | 结果 |
|---|---|
| 审计 errors / fixes | 0 / 0 |
| 真实项目导出（80x60 m 基地） | 15 个 LWPOLYLINE、9 个图层、0 个 3DFACE |
| 基地包围盒 | 80000 x 60000 mm（与输入一致） |
| 单位 | $INSUNITS = 6（毫米） |

**手写 LWPOLYLINE 的两个必须项：**

1. 100 AcDbEntity 与 100 AcDbPolyline 两个子类标记缺一不可——
   缺了 AutoCAD 能容忍，ezdxf 直接报 missing AcDbPolyline subclass。
2. LAYER 表的表头与每条记录都要 5（handle）与 330（owner）。
   缺了 AutoCAD 自己会补，ezdxf 记一条 Fixed invalid table head handle——
   这就是「文件不干净」的实证，严格解析器可能直接拒。

两条都是实测撞出来的：第一版只写了 LWPOLYLINE，审计报 1 个 fix；
补上表 handle 后才是 0 / 0。

### 1.3 编码与 $DWGCODEPAGE

**实测：**

```
R12   readback layers: ['0','Defpoints','\U+5267\U+573a\U+4f53\U+5757']
R2000 readback layers: ['0','Defpoints','\U+5267\U+573a\U+4f53\U+5757']
R2007 readback layers: ['0','Defpoints','剧场体块']
```

即 **R12/R2000 写中文不是 UTF-8，而是 \U+nnnn 转义**；R2007 起才是真 UTF-8。与 [ezdxf《DXF File Encoding》](https://ezdxf.readthedocs.io/en/stable/dxfinternals/fileencoding.html) 一致：

> Drawing files of DXF R2004 (AC1018) and prior are saved as ASCII files with the encoding set by the header variable $DWGCODEPAGE … Characters used in the drawing which do not exist in the chosen ASCII encoding are encoded as unicode characters with the schema \U+nnnn. Starting with DXF R2007 (AC1021) the drawing file is UTF-8 encoded.

**实测 GBK 路线可行**：设 $DWGCODEPAGE=ANSI_936 且文件用 gbk 落盘后，中文是真 GBK 字节，读回正常：

```
GBK bytes of '剧场体块': bee7b3a1cce5bfe9 found at: 3729
UTF-8 bytes would be: e589a7e59cbae4bd93e59d97 -> present? False
readback layers: ['0', 'Defpoints', '剧场体块']
readback DWGCODEPAGE: ANSI_936 encoding: gbk
```

**建议：**

- **首选 R2007（AC1021）+ UTF-8**：唯一「文件里是真 UTF-8、中文直接可读、$DWGCODEPAGE 仍有值」的组合，不必在两条转义规则里选边。R2007 是 2007 年版本，2026 年不构成兼容问题。
- **若必须兼容 R2000**：图层名写纯 ASCII（`A-BLOCK`、`A-SITE`），中文只走 TEXT 并显式转 \U+nnnn；或 $DWGCODEPAGE=ANSI_936 + GBK 落盘（实测可行，但读方要认这个 codepage）。
- **不要**：R2000 + UTF-8 落盘（文件里会是 \U+ 转义的乱码样文本）；R12 + 声称有单位。

### 1.4 DXF 最小字段表（R2000 / AC1015）

| Section | 条目 | 必需字段 | 依据 |
|---|---|---|---|
| HEADER | $ACADVER | 1 / AC1015 | ezdxf headervars，mindxf=AC1009 |
| HEADER | $INSUNITS | 70 / 6（米） | 实测 R12 写不出；[Autodesk 值表](https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-DXF/files/GUID-A85E8E67-27CD-4C59-BE61-4DC9FADBE74A.htm)：6 = Meters |
| HEADER | $MEASUREMENT | 70 / 1（公制） | 同上，mindxf=AC1015 |
| HEADER | $EXTMIN | 10/20/30 三 double | Autodesk："drawing extents lower-left corner (in WCS)" |
| HEADER | $EXTMAX | 10/20/30 三 double | 同上 upper-right |
| HEADER | $DWGCODEPAGE | 3 / ANSI_936 或 ANSI_1252 | Autodesk："Drawing code page" |
| HEADER | $HANDSEED | 5 / hex | ezdxf 文档：R13+ 要求 $ACADVER + $HANDSEED |
| TABLES | TABLE/LAYER | 至少 '0' 一条 | ezdxf："LAYER with at least an entry for layer '0'" |
| TABLES | LAYER 条目 | 2/名字、70/0、62/颜色、6/CONTINUOUS | 实测手写通过 audit |
| TABLES | LTYPE / STYLE / APPID / DIMSTYLE / BLOCK_RECORDS | 各自最小条目 | ezdxf R13+ 要求列表 |
| ENTITIES | 3DFACE | 8/图层 + 10..33 四角 xyz + 70/0 | Autodesk 3DFACE group codes |
| ENTITIES | LWPOLYLINE（若用） | 90/顶点数、70/闭合、38/elevation、39/thickness、每顶点 10+20 | Autodesk LWPOLYLINE group codes |
| ENTITIES | TEXT | 8/图层、10/20/30、40/字高、1/内容 | 实测写出可读 |
| BLOCKS / OBJECTS / CLASSES | — | 空壳也要有（R2000 起） | 实测 ezdxf 三节合计约 6 KB |

**$EXTMIN/$EXTMAX 是「提示」不是「约束」**：实测写 R12 时 ezdxf 一律给 1e20/-1e20 哨兵（update_extents 只在 layout 有真实 bbox 时覆盖）。**零依赖写时必须自己算包围盒填进去**，否则 CAD 里「缩放到范围」会扑空。

---

## 2. .3dm

### 2.1 rhino3dm 不需要 Rhino 许可 —— 已核实

**官方来源三条，互相印证：**

1. [openNURBS 官方介绍页](https://developer.rhino3d.com/guides/opennurbs/what-is-opennurbs/)（作者 Dale Lear，2024-10-07 更新）逐条写明：

   > Commercial use is encouraged. The tools, support, and membership are free. **There are no restrictions. Neither copyright nor copyleft restrictions apply.** No contribution of effort or technology is required from the members, although it is encouraged.

2. PyPI 上 [rhino3dm 8.35.0](https://pypi.org/project/rhino3dm/) 的 License 字段是 **MIT License (MIT)**，作者 Robert McNeel & Associates，Release 日期 Sep 15, 2026。

3. [rhino3dm GitHub README](https://github.com/mcneel/rhino3dm) License 一节只有 MIT，全文没有提到任何 Rhino license / Zoo / Cloud Zoo / 激活要求。

**结论：写 .3dm 不需要 Rhino 许可，也不需要装 Rhino。** 本机实测：macOS 15.8.1 的 `/Applications` 里没有任何 Rhino/AutoCAD/Revit/SketchUp/ArchiCAD，`pip install rhino3dm`（5.5 MB wheel）装完即能写文件。

### 2.2 能否带 UserString（属性集）与图层 —— 已实测，可以

Python 侧实测（写 → 读回）：

```
Write: True 8432
objects=1 layers=1 units=UnitSystem.Meters
  type= Mesh layer= 0 name= block_b1 us= (('archai_block_id', 'b1'), ('archai_gfa', '240.0'))
     bbox= (0.0, 0.0, 0.0) (10.0, 8.0, 3.0)
     verts= 8 faces= 6
  layer: BLOCK (200, 200, 200, 255)
```

即 **UserString 和 Layer 都能落在 .3dm 里并读回**，单位也能读回 Meters。可以把 archai 的 componentId / Pset_* 降成一串 `SetUserString(k, v)`，这与 #38 的 schema 对齐直接相关。

**Node 侧也能写，但 API 形状与 Python 不同且更啰嗦。** 本机实测踩到的差异（实现时必踩，先记下来）：

- `model.layers` / `model.objects` / `model.settings` 在 JS 里是**函数**（`model.layers()`），不是属性；`model.settings()` 才拿到设置对象。
- `layer.color` 只接受 `{r,g,b,a}` 小写键对象；传数组或大写键会被**静默吞成** `{r:0,g:0,b:0,a:0}`。
- `mesh.vertices` / `mesh.faces` 也是函数；要 `mesh.faces().addQuadFace(...)`。
- `UnitSystem.Meters` 是枚举对象，赋值给 `settings().modelUnitSystem` 后**同进程内读回是空对象**，但落盘再读是 Meters —— 即「读回看起来没生效」是假象。**验证必须落盘再读，不能在同进程里断言。**

**交叉读回实测**（Node 写 → Python 读）：

```
read ok: True
objects 1 layers 1 units UnitSystem.Meters
  Mesh layer 0 us (('archai_block_id','b1'),('archai_gfa','240.0')) bbox (0,0,0) (10,8,3)
```

### 2.3 主仓零依赖怎么不破

**事实：.3dm 没有可手写的文本子集。** 它是 openNURBS 的二进制归档（[官方 Getting Started](https://developer.rhino3d.com/guides/opennurbs/getting-started/) 描述的是 `ONX_Model::Read()` / `Write()` 与 C++ SDK，不是文本格式）。所以**不能像 DXF/IFC 那样零依赖自己写**。

| 形态 | 主仓零依赖 | 谁装 | 评价 |
|---|---|---|---|
| **A. bridge/ 独立包 + 可选依赖**（推荐） | 不破：主仓只产出中间格式（JSON/OBJ），转换在 bridge/ 里做 | 需要 .3dm 的人 `pip install rhino3dm`（MIT，5.5 MB，无许可门） | 与 #35「Windows 工作站驱动」天然对齐 |
| B. 主仓 vendored wasm | 形式上不破（不装 npm 包） | 要把 6.4 MB wasm 提交进仓 | 与「git clone 就能跑」冲突，且 wasm 是不可审计二进制 |
| C. 不写 .3dm，只给 OBJ | 不破 | — | Rhino 能直接读 OBJ，但丢图层/属性/单位 |

**建议 A**：`bridge/requirements.txt` 写 `rhino3dm==8.35.0`，主仓 `package.json` 一个依赖都不加。**判据**：主仓 `npm test` 在没装 rhino3dm 的机器上仍 161/161 通过 —— 本机已实测当前 161/161。

**注意版本分叉**：rhino3dm 9.2 beta 的 Python/JS API 从 RhinoCommon 生成，"Most 8.x Python and JavaScript scripts need changes"（README 原话）。所以 bridge/ 里要**钉死 8.x**（本机实测 8.35.0 可用）。

---

## 3. IFC 子集

### 3.1 最小可用字段集 —— 已用 IfcOpenShell 实测通过

**本机实测的最小 IFC4 文件（36 条实例，2146 字节）通过 --rules 校验，0 error：**

```
$ python -m ifcopenshell.validate minimal4.ifc --rules
Validating minimal4.ifc
No validation issues found.
0 error(s) found.
```

| 实体 | 必需字段（实测） | 备注 |
|---|---|---|
| IFCPROJECT | GlobalId, RepresentationContexts, UnitsInContext | OwnerHistory 全 $ 可 |
| IFCSIUNIT ×3 | LENGTHUNIT（.MILLI.,.METRE. 或 $,.METRE.）、AREAUNIT、VOLUMEUNIT | 见 §3.4 单位决生死 |
| IFCUNITASSIGNMENT | 三个 unit 的列表 | |
| IFCGEOMETRICREPRESENTATIONCONTEXT | ContextType='Model', CoordinateSpaceDimension=3, Precision, WorldCoordinateSystem | 实测漏了会有 2 个 error |
| IFCAXIS2PLACEMENT3D + IFCCARTESIANPOINT | 原点 (0,0,0) | 全 $ 的 axis/refDirection 可 |
| IFCSITE | GlobalId, ObjectPlacement, CompositionType='.ELEMENT.'，其余 $ | **14 个属性一个不能少**（§3.2 坑 1） |
| IFCBUILDING | 同上 | |
| IFCBUILDINGSTOREY | 同上 + Elevation（real） | **Revit 硬要求**（§3.5） |
| IFCLOCALPLACEMENT | PlacementRelTo（可 $）、RelativePlacement | 标高靠它，不靠 Elevation |
| IFCBUILDINGELEMENTPROXY（或 SLAB/WALL/COLUMN） | GlobalId, ObjectPlacement, Representation, PredefinedType='.NOTDEFINED.' | 实测 8 个属性 |
| IFCPRODUCTDEFINITIONSHAPE → IFCSHAPEREPRESENTATION | ContextOfItems, RepresentationIdentifier='Body', RepresentationType='SweptSolid', Items | |
| IFCEXTRUDEDAREASOLID | SweptArea, Position, ExtrudedDirection, Depth | |
| IFCARBITRARYCLOSEDPROFILEDEF + IFCPOLYLINE + IFCCARTESIANPOINT ×n | 轮廓闭合（首尾同点） | |
| IFCRELAGGREGATES ×3 | Project→Site→Building→Storey | 层级靠它 |
| IFCRELCONTAINEDINSPATIALSTRUCTURE | RelatedElements, RelatingStructure | 构件挂楼层 |
| IFCPROPERTYSET + IFCPROPERTYSINGLEVALUE ×n | Name, HasProperties | 属性集 |
| IFCRELDEFINESBYPROPERTIES | RelatedObjects, RelatingPropertyDefinition | pset 挂构件 |
| IFCMATERIAL + IFCRELASSOCIATESMATERIAL | Name / RelatedObjects, RelatingMaterial | 实测可加，通过校验 |
| IFCELEMENTQUANTITY + IFCQUANTITYAREA/VOLUME | Quantities 等 | 实测可加，通过校验 |

**属性可选性是从 schema 直接读出来的，不是猜的**（`ifcopenshell.ifcopenshell_wrapper.schema_by_name("IFC4")` 遍历 `all_attributes()` + `optional()`）：IFCPROJECT / IFCSITE / IFCBUILDING / IFCBUILDINGSTOREY / IFCBUILDINGELEMENTPROXY 都只有 GlobalId 是 REQ，其余除少数枚举外全部 OPT。

### 3.2 三个必须踩过才知道的坑

**坑 1：IfcSite 属性数少了会解析失败，而报错完全不指向问题。**

IFC4 的 IfcSite 有 14 个属性（自身 9 个 + 从 IfcSpatialStructureElement / IfcSpatialElement / IfcProduct / IfcObject / IfcRoot 继承）。第一版只写了 12 个：

```
#30=IFCSITE('2xSPxvUKr0kugbFTf53O9L',$,'Site',$,$,#31,$,$,.ELEMENT.,$,$,0.);
```

`ifcopenshell.open()` 只回一句 `Syntax error during parse, check logs`，而 `file.from_string()` 竟然**静默丢掉了 #75 之后的所有实例**（实测：声明 35 条，解析出 22 条，缺 75, 76, 77, 78, 79, 80, 81, 82, 83, 90, 91, 92, 93）。补成 14 个属性（末尾加 `$,$`）后立刻通过。

**这条对本票很关键**：零依赖手写 IFC 时，**属性个数写错不会给你「第 N 个属性错了」，只会给你一个总错，或者静默丢实例**。自检必须靠「数一遍逗号」或直接用 IfcOpenShell 校验，不能靠肉眼。

**坑 2：GlobalId 不是随便 22 个字符就行。**

第一版用 `'AxSPxvUKr0kugbFTf53O9L'` 这类自造 id，校验直接报 4 个错：

```
--- Error 1 ---
#93=IfcRelDefinesByProperties('BxSPxvUKr0kugbFTf53O9L',$,$,$,(#60),#90)
IfcGloballyUniqueId base64 validation:
    Guid first character must be either a 0, 1, 2, or 3.
```

首字符只能是 0/1/2/3，因为这 22 个字符是 128 位 UUID 的 base64 变体编码，首字符只承载 2 bit。**零依赖生成 GlobalId 必须遵守这条压缩规则** —— 纯字符串变换，零依赖可做，但算法必须写对。

用 `ifcopenshell.guid.new()` 重新生成全部 id 后，校验立刻 0 error。

**坑 3：中文不能直接写 UTF-8 到 STEP 里。**

实测把 `清水混凝土` 直接按 UTF-8 写进 SPF 字符串，读回来是**空串**（且不报错！）：

```
1 Name= ''
3 Name= 'C30 concrete'
```

正确做法：**UTF-16BE 的 hex 包在 \X2\ ... \X0\ 里**。实测通过：

```
escaped: \X2\5267573A4F535757\X0\
parsed Name: '剧场体块' == expected? True
pset name: '体块属性'
prop: [('材质', IfcLabel('清水混凝土'))]
```

即 `剧场体块` → `5267573A4F535757`。**零依赖实现时，非 ASCII 字符串一律走这条转义，不要赌读取方容忍裸 UTF-8** —— 实测 IfcOpenShell 不容忍，且是静默变空串，比报错更危险。

### 3.3 IfcOwnerHistory 能否全 $

**能。实测 0 error。**

IfcOwnerHistory 本身有 3 个 REQUIRED 属性（OwningUser / OwningApplication / CreationDate，实测读出），但 **IfcRoot.OwnerHistory 是 OPTIONAL**（[steptools 的 IFC4 schema 镜像](https://www.steptools.com/stds/ifc/html/t_ifcroot.html)：`OwnerHistory : OPTIONAL IfcOwnerHistory;`）。所以正确做法是**把 IfcOwnerHistory 整个省掉、所有 OwnerHistory 位置写 $**，而不是去构造一个属性不全的 IfcOwnerHistory。

实测：所有实体 OwnerHistory 写 $ 后 `--rules` 校验仍 0 error，读回 `f.by_type("IfcProject")[0].OwnerHistory` 是 `None`。

> 旁证：[bimant 的 IFC4.3 IfcOwnerHistory 页](https://bimant.com/ifc/IFC4_3/RC1/HTML/schema/ifcutilityresource/lexical/ifcownerhistory.htm) 记录 "IFC2x3 to IFC4 4.0.0.0 / IfcOwnerHistory ChangeAction / MODIFIED / Instantiation changed to OPTIONAL"，说明官方在 IFC4 就在往「可选」方向走。

### 3.4 IfcLocalPlacement 怎么表达 ±0.000 —— 这条最反直觉

**实测发现：IfcBuildingStorey.Elevation 属性不驱动几何。**

把 Elevation 改成 12.5，构件的世界坐标 z 范围**完全没变**：

```
C Elevation=12.5 on storey -> element z range: 0.0 3.0 (unchanged => Elevation is decorative)
   storey placement matrix z: 0.0
```

**真正决定标高的是 IfcLocalPlacement 链。** 实测用官方 API 建的参考模型，placement 是一条四层链：

```
-- placement chain --     (自下而上)
  IfcLocalPlacement  z: 0.0          <- 构件自身
  IfcLocalPlacement  z: 3600000.0    <- 楼层，+3.600 m（mm 单位模型）
  IfcLocalPlacement  z: 0.0          <- Building
  IfcLocalPlacement  z: 0.0          <- Site
```

所以表达 ±0.000 的正确做法：

- **IFCSITE 的 PlacementRelTo = $**（链条根），其 RelativePlacement 用 `IFCAXIS2PLACEMENT3D(#原点,$,$)` —— 这就是世界原点。
- **IFCBUILDINGSTOREY 的 RelativePlacement 的 Location z = 该层楼面相对 ±0.000 的标高**（单位按 IfcUnitAssignment）。±0.000 层 z 就是 `0.0`；地下一层 `-3.0`（米制）或 `-3000.0`（mm 制）。
- **构件的 RelativePlacement** 一般给 0，几何体自己带 z。
- **同时把 IfcBuildingStorey.Elevation 写成同一个数**（给人看、给 Revit 认层）。它是「声明」不是「几何」，但两边不一致会让下游显示奇怪的层标高。

**单位是生死线（实测）：**

```
mm profile (10000x8000, h=3000) + MILLI METRE  -> (240.0, 268.0)
m  profile (10x8, h=3)         + METRE         -> (240.0, 268.0)
mm profile but METRE declared (mismatch)       -> (240000000000.0, 268000000.0)
```

即**坐标数值与 IFCSIUNIT 前缀必须自洽**。错配时文件仍然「合法」（能读、能算），但体积差 10^9 倍。archai 内部是米，所以要么坐标直接写米 + `IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)`，要么坐标 ×1000 + `.MILLI.`。**建议前者**：少一次乘法，就少一个错的地方，而且与 OBJ 导出口径一致（README：单位米、y=0 就是 ±0.000）。

### 3.5 Revit 打开会不会报错或丢属性

**未取得官方逐条结论** —— 本机没有 Revit，Autodesk 的 IFC 导入文档没有给出「最小实体集」的规范清单。目前能拿到的最高可信度证据是 [OSArch Wiki《Revit IFC import pitfalls》](https://wiki.osarch.org/revit-setup-for-openbim-revit-ifc-import-pitfalls/)（最后更新 2026-07-13，标注 "Last test: revit-ifc 21.1"）：

> **Having an IfcBuildingStorey is optional in IFC standards but mandatory for Revit** (Last test: revit-ifc 21.1). Else an empty file will be created. Building elements like walls will be missing.

> In IFC standards an IfcProduct can be contained in an IfcSite, IfcBuilding, IfcBuildingStorey or IfcSpace. However if you do so, Revit will link element to a newly created Level called Default on import.

> Revit has currently no option to choose which base point an IFC model should be positioned by, it will be placed at the internal origin. If the IFC model is placed to far from this origin, Revit will not import your model correctly.

**这三条直接改写本票的结论：**

1. **IFCBUILDINGSTOREY 不是「最好有」，是 Revit 的硬要求** —— 没有它会得到空文件。§3.1 的字段表里 Storey 必须保留，不能因为「IFC 标准允许」就省。实测我确实造过一个没 Storey 的变体（`nostorey.ifc`，33 条实例），IfcOpenShell 校验 0 error、**但它对 Revit 是无用的** —— 这正是「通过校验 ≠ 能用」的典型例子。
2. **构件必须挂在 IFCBUILDINGSTOREY 下**（IFCRELCONTAINEDINSPATIALSTRUCTURE 指向楼层），不能图省事挂到 Site/Building，否则 Revit 会自造一个叫 Default 的层。
3. **模型要靠近原点** —— archai 原点在基地西南角、坐标都是几十米量级，天然满足；但如果有大坐标（真实测绘坐标），必须先 offset。

**属性会不会丢：未取得 Revit 侧实测。** 可以确定的是 IFCPROPERTYSET + IFCRELDEFINESBYPROPERTIES 的组合 IfcOpenShell 能完整读回（实测 `Pset_ArchaiMassing: [('GFA', IfcAreaMeasure(240.)), ('Floors', IfcInteger(4))]`）。**这一条必须由装了 Revit 的工作站上的人验，不能靠推断结票。**

---

## 4. 验收手法

### 4.1 DXF：能无 GUI 验，且能验到「量一遍」这一层

**本机实测（macOS，无 LibreCAD、无 FreeCAD、无 QCAD、无 OpenSCAD、无 Blender）：**

| 手法 | 命令 | 实测结果 |
|---|---|---|
| 结构校验（CLI） | `python -m ezdxf audit file.dxf` | 好文件 `No errors found.` exit 0；**截断文件也 exit 0 / No errors found** ← 不能单独当闸门 |
| 严格读取 | `ezdxf.readfile()` + `doc.audit()` | 好文件 0 error 0 fix；截断文件**抛异常**；`recover.readfile` 能抢救 |
| 量尺寸 | 遍历 3DFACE 的 vtx0..vtx3 求 bbox / 对角线 | 实测量出 10×8×3、对角线 12.806248 = √(10²+8²) |
| 出图看（CLI） | `python -m ezdxf draw -o out.png file.dxf` | 实测生成 13624 B PNG，exit 0 |
| 出图看（代码） | `Frontend(RenderContext(doc), MatplotlibBackend(ax))` | 实测生成图，六面渲染正常（需 Pillow） |

**关键提醒**：`ezdxf audit` 子命令对截断文件不报错（实测 exit 0），所以**闸门必须是 `readfile()` + `audit()`，不是 CLI 的 audit**。这是本机实测出来的差异，不是文档写的。

**LibreCAD 未取得**：官方仓库 `main.cpp` 抓取超时，没拿到命令行参数清单。论坛帖提到命令行转 PDF/SVG 需要 X11 环境，本机无 GUI 无法验证。**不建议把 LibreCAD 写进验收链** —— ezdxf 已覆盖「结构 + 尺寸 + 出图」三件事，而且可编程。

### 4.2 IFC：有成熟的无 GUI 校验器，且有退出码

**IfcOpenShell 实测（ifcopenshell 0.9.0.post1）：**

```
$ python -m ifcopenshell.validate minimal4.ifc --rules
Validating minimal4.ifc
No validation issues found.
0 error(s) found.                                    -> exit 0

$ python -m ifcopenshell.validate minimal3.ifc --rules
--- Error 1 --- ... Guid first character must be either a 0, 1, 2, or 3.   -> exit 1

$ python -m ifcopenshell.validate noctx.ifc --rules
2 error(s) found.                                    -> exit 1
```

**退出码可用（0/1），这是能当 CI 闸门的前提。** CLI 参数实测：`--rules`（跑 express 规则，**需要 pytest 已安装**，否则内部 rule_executor 会 `ImportError: No module named '_pytest'`）、`--json`、`--fields`、`--spf`、`--recursion-limit`。

**几何回校也能无 GUI 做（实测）：**

```
$ python readback.py
element 'Block b1'
  measured W x D x H = 10.000 x 8.000 x 3.000 m
  volume = 240.000 m3 (formula 240.0), area = 268.0 m2
  base z = 0.000  (must equal IfcBuildingStorey.Elevation + local z)
```

用的是 `ifcopenshell.geom.create_shape()` + `ifcopenshell.util.shape.get_volume()/get_area()`。**这意味着「写出去 → 读回来 → 量一遍 → 和预期比」这条确定性回校闭环，在 IFC 上完全可以脚本化，不需要开任何 GUI。**

IfcConvert（IFC→obj/glb/dae/svg）本机**未安装**（pip 只装了 python 模块，没装含 IfcConvert 的发行版），只从[官方 Usage 文档](https://docs.ifcopenshell.org/ifcconvert/usage.html)确认了能力与参数（`IfcConvert input.ifc output.glb`、`--include entities`、`-j` 线程数、SVG 出平面图）。**用它属可选增强，不在验收必需项里。**

### 4.3 .3dm：能自校，但「人开一遍」这一关无法绕

- **能无 GUI 自校**：rhino3dm 写完后用 rhino3dm 读回，比对对象数、图层、UserString、bbox（本机实测通过）。这是「写出去 → 读回来」的确定性回校。
- **不能用第三方独立校验**：没有第二个独立实现能读 .3dm 并报「这个文件对不对」（openNURBS 是唯一实现）。**同源自校 ≠ 独立验证**，这一点必须在结票时说清楚。
- **必须由人开 Rhino 抽检一次**：Rhino 只有 Windows/macOS GUI 版。建议在 Windows 工作站上，由人在 Rhino 里打开、选中体块、用 Distance / BoundingBox 量一遍宽度与层高，并检查图层与属性是否在 Object Properties → Attribute User Text 里。

### 4.4 「谁来做打开并量一遍的验收」—— 建议

| 格式 | 谁能无 GUI 验 | 谁必须开 GUI | 建议的验收责任人 |
|---|---|---|---|
| **DXF** | ezdxf：readfile()+audit()（结构）、遍历顶点量尺寸（几何）、draw 出 PNG（肉眼）。Linux/macOS 都能跑 | 可选：AutoCAD 看一眼 | 本机脚本做闸门；AutoCAD 只在 Windows 工作站抽检一次，确认无「代理实体 / 文字乱码」 |
| **IFC** | IfcOpenShell：validate --rules（结构，有退出码）+ geom.create_shape 量体积/面积/标高（几何）。Linux/macOS 都能跑 | **必须**：Revit 打开一次，确认没报错、楼层在、Pset 在 | 本机脚本做闸门；**Revit 那一关由 Windows 工作站上的人做**，因为 §3.5 三条只有真机才验得了 |
| **.3dm** | rhino3dm 读回自校（同源，不算独立） | **必须**：Rhino 打开、量一遍、看 UserString | **只能由装了 Rhino 的 Windows/macOS 上的人做**，脚本只能做「写→读」往返一致性检查 |

**结论**：DXF 与 IFC 的「量一遍」可以完全自动化，进独立校验脚本（不破零依赖 —— 这些脚本不属主仓运行时）。**唯一必须人做的两件事是 Revit 开 IFC、Rhino 开 .3dm**，而这两件事都只能在 Windows 工作站上做 —— 这正好与 #35 定的「驱动只能发生在 Windows 工作站」一致。

---

## 5. 各格式最小字段表（汇总）

### 5.1 DXF R2000（AC1015）—— 零依赖可写

```
0/SECTION  2/HEADER
  9/$ACADVER        1/AC1015
  9/$INSUNITS      70/6            # 6 = 米，Autodesk 值表
  9/$MEASUREMENT   70/1
  9/$DWGCODEPAGE    3/ANSI_1252    # 或 ANSI_936 + GBK 落盘
  9/$EXTMIN    10/20/30            # 必须自己算包围盒
  9/$EXTMAX    10/20/30
  9/$HANDSEED       5/<hex>
0/ENDSEC
0/SECTION  2/TABLES
  0/TABLE 2/LAYER 70/1
    0/LAYER 2/0 70/0 62/7 6/CONTINUOUS
  0/ENDTAB
0/ENDSEC
0/SECTION  2/ENTITIES
  0/3DFACE 8/<layer> 10/20/30 11/21/31 12/22/32 13/23/33 70/0   # ×6 每体块
0/ENDSEC
0/EOF
```

### 5.2 IFC4 STEP —— 零依赖可写

见 §3.1 表格。**必需链**：IFCPROJECT(UnitsInContext, RepresentationContexts) → IFCSITE → IFCBUILDING → **IFCBUILDINGSTOREY（Revit 硬要求）** → IFCBUILDINGELEMENTPROXY | IFCSLAB | IFCWALL | IFCCOLUMN → IFCPROPERTYSET；标高靠 IFCLOCALPLACEMENT 链，不靠 Elevation；IfcOwnerHistory 全 $；非 ASCII 走 \X2\<UTF-16BE hex>\X0\；GlobalId 首字符必须是 0/1/2/3。

### 5.3 .3dm —— **必须借第三方**

| 项 | 值 |
|---|---|
| 库 | rhino3dm（Python `==8.35.0` / npm） |
| 许可 | MIT，**不需 Rhino 许可**（[openNURBS 页面](https://developer.rhino3d.com/guides/opennurbs/what-is-opennurbs/)："There are no restrictions"） |
| 位置 | `bridge/requirements.txt`，主仓 `package.json` 不加依赖 |
| 能带 | mesh 几何、Layer、ObjectAttributes.UserString（实测全通过） |
| 单位陷阱 | `settings().modelUnitSystem` 在 JS 里同进程读回是空对象，**必须落盘再读**才能验证 |
| 版本陷阱 | 9.2 beta 的 Python/JS API 与 8.x 不兼容，**钉死 8.x** |

---

## 6. 哪些必须借第三方（一句话版）

| 格式 | 主仓运行时依赖 | 校验依赖 | 人工开软件 |
|---|---|---|---|
| DXF | **0**（纯字符串拼接） | ezdxf（脚本，不进仓） | 抽检 |
| IFC | **0**（纯字符串拼接 + GlobalId 压缩 + \X2\ 转义） | IfcOpenShell（脚本，不进仓） | **必须**（Revit） |
| .3dm | **rhino3dm**（进 bridge/） | rhino3dm 自校 + 人 | **必须**（Rhino） |

---

## 7. 明确不做 / 写不到的地方

- **DXF 真实体**：3DSOLID 要 ACIS 私有数据，零依赖写不出。3DFACE 只能是「六张面」，下游做布尔/求交不行。
- **DXF R12 + LWPOLYLINE**：不存在这个组合。
- **DXF R12 + 单位**：$INSUNITS 在 R12 写不出来。
- **IFC 裸 UTF-8 中文**：实测被静默吞成空串，比报错更危险。
- **跳过 IFCBUILDINGSTOREY**：IFC 标准允许、IfcOpenShell 校验 0 error，但 Revit 会开出空文件。
- **.3dm 零依赖**：格式是二进制归档，没有文本子集；同源自校不能替代独立验证。
- **本机开任何建模软件验**：本机 `/Applications` 无 Rhino/AutoCAD/Revit/SketchUp/ArchiCAD，只有 CADCraft；这一条只能到 Windows 工作站上补。

## 8. 复现命令

```bash
# 一次性准备（不进仓，只在 /tmp）
python3.14 -m venv /tmp/archai-fmt/venv314
/tmp/archai-fmt/venv314/bin/pip install rhino3dm==8.35.0 ezdxf ifcopenshell pytest matplotlib Pillow

# DXF：结构 + 几何
/tmp/archai-fmt/venv314/bin/python -c "import ezdxf; d=ezdxf.readfile('box_R2000.dxf'); a=d.audit(); print(d.dxfversion, len(a.errors))"

# IFC：结构（有退出码）
/tmp/archai-fmt/venv314/bin/python -m ifcopenshell.validate minimal4.ifc --rules; echo $?

# IFC：几何回校（量体积/面积/bbox）
/tmp/archai-fmt/venv314/bin/python readback.py
```

版本实测：ezdxf 1.4.5、ifcopenshell 0.9.0.post1、rhino3dm 8.35.0、Python 3.14.10、Node v22.23.4、macOS 15.8.1 arm64。
