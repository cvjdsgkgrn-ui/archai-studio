"""三种导出：DXF（3DFACE/R2000）、IFC4 子集、.3dm。

DXF 与 IFC 全部手写，不借第三方；.3dm 必须借 rhino3dm（二进制 openNURBS 归档）。
依据：docs/research/2026-11-17-export-formats.md 的实测结论。
"""
from __future__ import annotations

import uuid

MM = 1000.0

# DXF 手写的最小 R2000 骨架：$INSUNITS 只在 R2000 起能写，3DFACE 每角带 WCS 三坐标。
DXF_HEAD = """0
SECTION
2
HEADER
9
$ACADVER
1
AC1015
9
$INSUNITS
70
6
9
$MEASUREMENT
70
1
0
ENDSEC
0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
4
0
LAYER
2
0
70
0
62
7
6
CONTINUOUS
0
LAYER
2
A-MASS
70
0
62
150
6
CONTINUOUS
0
LAYER
2
A-SLAB
70
0
62
30
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
0
SECTION
2
ENTITIES
"""

DXF_TAIL = """0
ENDSEC
0
EOF
"""


def _tag(code, value):
    return f"{code}\n{value}\n"


def _face(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, layer):
    """一个 3DFACE：四角全带 xyz（group 10..33），这是能回答「量出来等不等于真实尺寸」的唯一写法。"""
    return (
        _tag(0, "3DFACE") + _tag(8, layer)
        + _tag(10, f"{x0:.4f}") + _tag(20, f"{y0:.4f}") + _tag(30, f"{z0:.4f}")
        + _tag(11, f"{x1:.4f}") + _tag(21, f"{y1:.4f}") + _tag(31, f"{z1:.4f}")
        + _tag(12, f"{x2:.4f}") + _tag(22, f"{y2:.4f}") + _tag(32, f"{z2:.4f}")
        + _tag(13, f"{x3:.4f}") + _tag(23, f"{y3:.4f}") + _tag(33, f"{z3:.4f}")
        + _tag(70, 0)
    )


def _box(x0, y0, z0, x1, y1, z1, layer):
    """六面体：底面、顶面、四个侧面。坐标全部以米写，配 $INSUNITS=6（米）。"""
    out = []
    b = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)]
    t = [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    out.append(_face(*b[0], *b[1], *b[2], *b[3], layer))
    out.append(_face(*t[3], *t[2], *t[1], *t[0], layer))
    for i in range(4):
        j = (i + 1) % 4
        out.append(_face(*b[i], *b[j], *t[j], *t[i], layer))
    return "".join(out)


def to_dxf(deepen: dict) -> str:
    """体量画实高，楼板画 200 mm 厚的板。毫米输入，米输出（$INSUNITS=6）。"""
    body = []
    for c in deepen["components"]:
        x0 = c["origin"][0] / MM
        y0 = c["origin"][1] / MM
        z0 = c["origin"][2] / MM
        x1 = x0 + c["width"] / MM
        y1 = y0 + c["depth"] / MM
        high = c.get("heightZ") or c.get("thickness") or 0
        layer = "A-MASS" if c["type"] == "mass" else "A-SLAB"
        body.append(_box(x0, y0, z0, x1, y1, z0 + high / MM, layer))
    return DXF_HEAD + "".join(body) + DXF_TAIL


# ── IFC4 ──────────────────────────────────────────────────────────────────────
_B64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$"


def ifc_guid() -> str:
    """22 字符压缩 GUID。首字符只有 0-3 —— 写错这一条校验直接报错。"""
    num = uuid.uuid4().int
    chars = []
    for _ in range(22):
        chars.append(_B64[num % 64])
        num //= 64
    return "".join(reversed(chars))


def _s(text) -> str:
    r"""SPF 字符串：非 ASCII 走 \X2\ UTF-16BE hex \X0\，裸 UTF-8 会被静默吞成空串。"""
    raw = str(text or "")
    if raw.isascii():
        return "'" + raw.replace("\\", "\\\\").replace("'", "''") + "'"
    return "'\\X2\\" + raw.encode("utf-16-be").hex().upper() + "\\X0\\'"


def to_ifc(deepen: dict) -> str:
    """最小 IFC4 STEP。三条硬约束：IfcSite 14 个属性、构件必须挂 IFCBUILDINGSTOREY、
    标高靠 IfcLocalPlacement 链而不是 IfcBuildingStorey.Elevation。

    属性顺序照 schema 逐个数：IfcSlab / IfcBuildingElementProxy 都是 9 个
    （GlobalId, OwnerHistory, Name, Description, ObjectType, ObjectPlacement,
    Representation, Tag, PredefinedType）。少写 ObjectType 会让 Representation
    落到错误位置 —— 文件能读，几何却是空的。
    """
    lines = ["ISO-10303-21;", "HEADER;", "FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');",
             "FILE_NAME('archai.ifc','',(''),(''),'archai-bridge','archai-bridge','');",
             "FILE_SCHEMA(('IFC4'));", "ENDSEC;", "DATA;"]
    n = [0]

    def add(entity: str) -> int:
        n[0] += 1
        lines.append(f"#{n[0]}={entity};")
        return n[0]

    # 单位：坐标写米，配 .METRE. 不加前缀 —— 与 OBJ 口径一致，少一次乘法就少一个错处。
    length = add("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)")
    area = add("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)")
    volume = add("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)")
    units = add(f"IFCUNITASSIGNMENT((#{length},#{area},#{volume}))")
    origin = add("IFCCARTESIANPOINT((0.,0.,0.))")
    axis = add(f"IFCAXIS2PLACEMENT3D(#{origin},$,$)")
    ctx = add(f"IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#{axis},$)")
    project = add(f"IFCPROJECT('{ifc_guid()}',$,{_s(deepen['project'].get('name'))},$,$,$,$,(#{ctx}),#{units})")

    site_place = add(f"IFCLOCALPLACEMENT($,#{axis})")
    # IfcSite 自身 9 + 继承 5 = 14 个属性。少写一个，解析器静默丢掉后面所有实例。
    site = add(f"IFCSITE('{ifc_guid()}',$,{_s('场地')},$,$,#{site_place},$,$,.ELEMENT.,$,$,0.,$,$)")
    bld_place = add(f"IFCLOCALPLACEMENT(#{site_place},#{axis})")
    building = add(f"IFCBUILDING('{ifc_guid()}',$,{_s(deepen['project'].get('name'))},$,$,"
                   f"#{bld_place},$,$,.ELEMENT.,$,$,$)")
    add(f"IFCRELAGGREGATES('{ifc_guid()}',$,$,$,#{project},(#{site}))")

    levels = deepen["levels"] or [{"id": "L1", "name": "pm0", "elevation": 0}]
    storeys = {}
    for level in levels:
        z = level["elevation"] / MM
        pt = add(f"IFCCARTESIANPOINT((0.,0.,{z:.4f}))")
        ax = add(f"IFCAXIS2PLACEMENT3D(#{pt},$,$)")
        place = add(f"IFCLOCALPLACEMENT(#{bld_place},#{ax})")
        # 第 10 个属性是 Elevation：写同一个数，但它只是声明，几何由上面的 placement 决定。
        storeys[level["elevation"]] = add(
            f"IFCBUILDINGSTOREY('{ifc_guid()}',$,{_s(level['name'])},$,$,#{place},$,$,.ELEMENT.,{z:.4f})"
        )
    add(f"IFCRELAGGREGATES('{ifc_guid()}',$,$,$,#{building},("
        + ",".join(f"#{s}" for s in storeys.values()) + "))")

    by_storey = {}
    for c in deepen["components"]:
        x = c["origin"][0] / MM
        y = c["origin"][1] / MM
        z = c["origin"][2] / MM
        w = c["width"] / MM
        d = c["depth"] / MM
        h = (c.get("heightZ") or c.get("thickness") or 0) / MM
        pts = [add(f"IFCCARTESIANPOINT(({px:.4f},{py:.4f}))")
               for px, py in ((0.0, 0.0), (w, 0.0), (w, d), (0.0, d), (0.0, 0.0))]
        profile = add("IFCPOLYLINE((" + ",".join(f"#{p}" for p in pts) + "))")
        area_def = add(f"IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#{profile})")
        pt = add(f"IFCCARTESIANPOINT(({x:.4f},{y:.4f},{z:.4f}))")
        pos = add(f"IFCAXIS2PLACEMENT3D(#{pt},$,$)")
        direction = add("IFCDIRECTION((0.,0.,1.))")
        solid = add(f"IFCEXTRUDEDAREASOLID(#{area_def},#{pos},#{direction},{h:.4f})")
        shape = add(f"IFCSHAPEREPRESENTATION(#{ctx},'Body','SweptSolid',(#{solid}))")
        prod_shape = add(f"IFCPRODUCTDEFINITIONSHAPE($,$,(#{shape}))")
        storey_id = storeys.get(c["elevation"]) or list(storeys.values())[0]
        comp_place = add(f"IFCLOCALPLACEMENT(#{storey_id},#{axis})")
        if c["type"] == "slab":
            element = add(f"IFCSLAB('{ifc_guid()}',$,{_s(c['name'])},$,$,"
                          f"#{comp_place},#{prod_shape},$,.FLOOR.)")
        else:
            element = add(f"IFCBUILDINGELEMENTPROXY('{ifc_guid()}',$,{_s(c['name'])},$,$,"
                          f"#{comp_place},#{prod_shape},$,.NOTDEFINED.)")
        by_storey.setdefault(c["elevation"], []).append(element)

        # 属性集：构件 id 是回校的匹配键，必须写进去。
        p1 = add(f"IFCPROPERTYSINGLEVALUE('componentId',$,IFCLABEL({_s(c['id'])}),$)")
        p2 = add(f"IFCPROPERTYSINGLEVALUE('width',$,IFCLENGTHMEASURE({w:.4f}),$)")
        p3 = add(f"IFCPROPERTYSINGLEVALUE('depth',$,IFCLENGTHMEASURE({d:.4f}),$)")
        p4 = add(f"IFCPROPERTYSINGLEVALUE('levelId',$,IFCLABEL({_s(c['levelId'])}),$)")
        pset = add(f"IFCPROPERTYSET('{ifc_guid()}',$,{_s('Pset_Archai')},$,(#{p1},#{p2},#{p3},#{p4}))")
        add(f"IFCRELDEFINESBYPROPERTIES('{ifc_guid()}',$,$,$,(#{element}),#{pset})")

    for elev, elements in by_storey.items():
        add(f"IFCRELCONTAINEDINSPATIALSTRUCTURE('{ifc_guid()}',$,$,$,("
            + ",".join(f"#{e}" for e in elements) + f"),#{storeys[elev]})")

    lines += ["ENDSEC;", "END-ISO-10303-21;", ""]
    return "\n".join(lines)


# ── .3dm ─────────────────────────────────────────────────────────────────────
def to_3dm(deepen: dict, path):
    """需要 rhino3dm（MIT，不需要 Rhino 许可）。Layer 与 UserString 都能带，回校靠 componentId。"""
    import rhino3dm as r3

    model = r3.File3dm()
    model.Settings.ModelUnitSystem = r3.UnitSystem.Meters
    layers = {}
    for name, color in (("archai::mass", (150, 150, 150, 255)), ("archai::slab", (30, 30, 150, 255))):
        layer = r3.Layer()
        layer.Name = name
        layer.Color = color
        layers[name] = model.Layers.Add(layer)

    for c in deepen["components"]:
        ox, oy, oz = c["origin"][0] / MM, c["origin"][1] / MM, c["origin"][2] / MM
        w = c["width"] / MM
        d = c["depth"] / MM
        h = (c.get("heightZ") or c.get("thickness") or 0) / MM
        # rhino3dm 8.35.0 的 Box 只接受 BoundingBox（不是 Plane+尺寸三参），作用域内轴向对齐即可。
        bbox = r3.BoundingBox(r3.Point3d(ox, oy, oz), r3.Point3d(ox + w, oy + d, oz + h))
        brep = r3.Brep.CreateFromBox(r3.Box(bbox))
        attrs = r3.ObjectAttributes()
        attrs.LayerIndex = layers["archai::mass" if c["type"] == "mass" else "archai::slab"]
        attrs.Name = c["id"]
        attrs.SetUserString("componentId", c["id"])
        attrs.SetUserString("archaiType", c["type"])
        attrs.SetUserString("elevation_mm", str(c["elevation"]))
        model.Objects.AddBrep(brep, attrs)
    model.Write(str(path), 6)
    return str(path)