"""三种导出：DXF（2D 平面 / R2000）、IFC4 子集、.3dm（三维体量）。

DXF 与 IFC 全部手写，不借第三方；.3dm 必须借 rhino3dm（二进制 openNURBS 归档）。
分工（2026-12-02）：DXF 只出 CAD 画平面 —— 全部 LWPOLYLINE，z 恒 0，按「类型-楼层」分图层；
三维体量只走 .3dm（Brep）与 IFC（ExtrudedAreaSolid），不再用 3DFACE 在 DXF 里重复表达。
依据：docs/research/2026-11-17-export-formats.md 的实测结论。
"""
from __future__ import annotations

import math
import uuid

MM = 1000.0

# DXF 手写的最小 R2000 骨架：$INSUNITS 只在 R2000 起能写。
# 图层表按构件动态生成（A-MASS-<层> / A-SLAB-<层>），所以头尾拆成三段。
DXF_HEAD_PRE = """0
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
5
2
330
0
100
AcDbSymbolTable
70
{count}
"""

DXF_MID = """0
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


def _layer(name, color, handle):
    """一条 LAYER 记录。

    R2000 里每条记录都要 5（handle）、330（owner）与两个子类标记。
    缺了 AutoCAD 自己会补，ezdxf 会记一条 Fixed invalid table head handle ——
    那就是「文件不干净」的实证，严格解析器可能直接拒。
    """
    return (
        _tag(0, "LAYER")
        + _tag(5, format(handle, "X"))
        + _tag(330, "2")
        + _tag(100, "AcDbSymbolTableRecord")
        + _tag(100, "AcDbLayerTableRecord")
        + _tag(2, name)
        + _tag(70, 0)
        + _tag(62, color)
        + _tag(6, "CONTINUOUS")
    )


def _poly(x0, y0, x1, y1, layer):
    """一个闭合 LWPOLYLINE：只有 x/y，elevation 与 thickness 都写 0 —— 这是 2D 平面。"""
    return (
        _tag(0, "LWPOLYLINE")
        + _tag(100, "AcDbEntity") + _tag(8, layer)
        + _tag(100, "AcDbPolyline") + _tag(90, 4) + _tag(70, 1)
        + _tag(38, "0") + _tag(39, "0")
        + _tag(10, f"{x0:.4f}") + _tag(20, f"{y0:.4f}")
        + _tag(10, f"{x1:.4f}") + _tag(20, f"{y0:.4f}")
        + _tag(10, f"{x1:.4f}") + _tag(20, f"{y1:.4f}")
        + _tag(10, f"{x0:.4f}") + _tag(20, f"{y1:.4f}")
    )


def _poly_points(points, layer):
    """任意顶点数的闭合 2D LWPOLYLINE（用于异形多边形体块/楼板）。"""
    verts = "".join(_tag(10, f"{px:.4f}") + _tag(20, f"{py:.4f}") for px, py in points)
    return (
        _tag(0, "LWPOLYLINE")
        + _tag(100, "AcDbEntity") + _tag(8, layer)
        + _tag(100, "AcDbPolyline") + _tag(90, len(points)) + _tag(70, 1)
        + _tag(38, "0") + _tag(39, "0")
        + verts
    )


def plan_layer(component: dict, levels) -> str:
    """构件在平面图里的图层：A-MASS-F<n> / A-SLAB-F<n>。

    图层是 DXF 里唯一的语义，所以按楼层分开 —— 所有楼板的矩形在 z=0 是重叠的，
    不分层的话平面图没法看。

    **编号规则与 core（packages/core/src/export/dxf.ts）严格一致**：
    按标高排序后的序号，F1 是最低层。两个入口导出同一个项目时图层名必须对得上，
    否则同一个人在网页导一份、在 bridge 导一份，CAD 里就是两套层。

    为什么不用 levelId：它是数据里可选的，同一栋楼有的构件有、有的没有，
    直接用会出现 A-MASS-L1 与 A-MASS-F1 并存 —— 同一层被拆成两个图层。
    levels 表已经按标高排好序（deepen.project 里 sort 过），取它的下标即可。
    """
    kind = "A-MASS" if component["type"] == "mass" else "A-SLAB"
    elevation = component["elevation"]
    # levels 里的 elevation 是毫米整数，直接定位；找不到就退回第一层（不编造层号）
    index = next((i for i, lv in enumerate(levels) if lv["elevation"] == elevation), 0)
    return kind + "-F" + str(index + 1)


def to_dxf(deepen: dict) -> str:
    """2D 平面：每个构件一个闭合矩形，z 恒 0，按「类型-楼层」分图层。

    高度不写进 DXF：三维体量在 .3dm（Brep）与 IFC（ExtrudedAreaSolid）里表达。
    毫米输入，米输出（$INSUNITS=6）。
    """
    levels = deepen.get("levels") or []
    body = []
    names = set()
    for c in deepen["components"]:
        layer = plan_layer(c, levels)
        names.add(layer)
        poly = c.get("polygon")
        if isinstance(poly, list) and len(poly) >= 3:
            pts = [(pt[0] / MM, pt[1] / MM) for pt in poly]
            body.append(_poly_points(pts, layer))
        else:
            x0 = c["origin"][0] / MM
            y0 = c["origin"][1] / MM
            x1 = x0 + c["width"] / MM
            y1 = y0 + c["depth"] / MM
            body.append(_poly(x0, y0, x1, y1, layer))
    ordered = sorted(names)
    colors = {n: 150 if n.startswith("A-MASS") else 30 for n in ordered}
    # handle 从 0x10 起顺排，避开表头用的 0x2。0 层是 DXF 保留层，必须存在。
    records = [_layer("0", 7, 0x10)]
    for i, name in enumerate(ordered):
        records.append(_layer(name, colors[name], 0x11 + i))
    head = DXF_HEAD_PRE.format(count=len(ordered) + 1) + "".join(records)
    return head + DXF_MID + "".join(body) + DXF_TAIL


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
        poly = c.get("polygon")
        if isinstance(poly, list) and len(poly) >= 3:
            local_pts = [(pt[0] / MM - x, pt[1] / MM - y) for pt in poly]
            local_pts.append(local_pts[0])
        else:
            local_pts = [(0.0, 0.0), (w, 0.0), (w, d), (0.0, d), (0.0, 0.0)]
        pts = [add(f"IFCCARTESIANPOINT(({px:.4f},{py:.4f}))") for px, py in local_pts]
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
def _rotate_xy(x: float, y: float, cx: float, cy: float, rot_deg: float) -> tuple[float, float]:
    if abs(rot_deg) < 0.01:
        return (x, y)
    rad = math.radians(rot_deg)
    dx = x - cx
    dy = y - cy
    c = math.cos(rad)
    s = math.sin(rad)
    return (cx + dx * c + dy * s, cy - dx * s + dy * c)


def _get_or_add_vertex(mesh, cache: dict[tuple[float, float, float], int], pt: tuple[float, float, float]) -> int:
    key = (round(pt[0], 6), round(pt[1], 6), round(pt[2], 6))
    idx = cache.get(key)
    if idx is None:
        idx = mesh.Vertices.Add(pt[0], pt[1], pt[2])
        cache[key] = idx
    return idx


def _add_tri(
    mesh,
    cache: dict[tuple[float, float, float], int],
    a: tuple[float, float, float],
    b: tuple[float, float, float],
    c: tuple[float, float, float],
) -> None:
    i0 = _get_or_add_vertex(mesh, cache, a)
    i1 = _get_or_add_vertex(mesh, cache, b)
    i2 = _get_or_add_vertex(mesh, cache, c)
    mesh.Faces.AddFace(i0, i1, i2)


def _add_quad(
    mesh,
    cache: dict[tuple[float, float, float], int],
    a: tuple[float, float, float],
    b: tuple[float, float, float],
    c: tuple[float, float, float],
    d: tuple[float, float, float],
) -> None:
    i0 = _get_or_add_vertex(mesh, cache, a)
    i1 = _get_or_add_vertex(mesh, cache, b)
    i2 = _get_or_add_vertex(mesh, cache, c)
    i3 = _get_or_add_vertex(mesh, cache, d)
    mesh.Faces.AddFace(i0, i1, i2, i3)


def _build_roof_mesh(c: dict, r3):
    """根据构件的 roof={type, height(mm)} 生成共享顶点、封底的闭合坡屋顶 Mesh（米制，Z 轴向上）。"""
    roof = c.get("roof")
    if not isinstance(roof, dict):
        return None
    rtype = roof.get("type")
    if rtype not in ("shed", "gable", "hip"):
        return None
    rh = float(roof.get("height") or 0) / MM
    if rh <= 0.05:
        return None

    ox, oy, oz = c["origin"][0] / MM, c["origin"][1] / MM, c["origin"][2] / MM
    w = c["width"] / MM
    d = c["depth"] / MM
    h = (c.get("heightZ") or c.get("thickness") or 0) / MM
    z0 = oz + h
    z1 = z0 + rh
    rot_deg = float(c.get("rotDeg") or 0)
    cx = ox + w / 2.0
    cy = oy + d / 2.0

    mesh = r3.Mesh()
    cache: dict[tuple[float, float, float], int] = {}

    poly = c.get("polygon")
    if c.get("isPolygon") and isinstance(poly, list) and len(poly) >= 3:
        pts = [(pt[0] / MM, pt[1] / MM) for pt in poly]
        n = len(pts)
        pcx = sum(p[0] for p in pts) / n
        pcy = sum(p[1] for p in pts) / n
        c_bot = (pcx, pcy, z0)
        if rtype == "shed":
            ys = [p[1] for p in pts]
            min_y, max_y = min(ys), max(ys)
            span = max(0.01, max_y - min_y)
            z_at = lambda py: z0 + rh * (1.0 - (py - min_y) / span)
            c_top = (pcx, pcy, z_at(pcy))
            for i in range(n):
                a = pts[i]
                b = pts[(i + 1) % n]
                a0 = (a[0], a[1], z0)
                b0 = (b[0], b[1], z0)
                a1 = (a[0], a[1], z_at(a[1]))
                b1 = (b[0], b[1], z_at(b[1]))
                _add_tri(mesh, cache, a1, b1, c_top)
                _add_quad(mesh, cache, a0, b0, b1, a1)
                _add_tri(mesh, cache, b0, a0, c_bot)
        else:
            apex = (pcx, pcy, z1)
            for i in range(n):
                a = pts[i]
                b = pts[(i + 1) % n]
                a0 = (a[0], a[1], z0)
                b0 = (b[0], b[1], z0)
                _add_tri(mesh, cache, a0, b0, apex)
                _add_tri(mesh, cache, b0, a0, c_bot)
    else:
        def pt3(x: float, y: float, z: float) -> tuple[float, float, float]:
            rx, ry = _rotate_xy(x, y, cx, cy, rot_deg)
            return (rx, ry, z)

        x0, x1 = ox, ox + w
        y0, y1 = oy, oy + d
        nw0 = pt3(x0, y0, z0)
        ne0 = pt3(x1, y0, z0)
        se0 = pt3(x1, y1, z0)
        sw0 = pt3(x0, y1, z0)

        # 封底面（保证 Brep.CreateFromMesh 输出闭合实体 IsSolid=True）
        _add_quad(mesh, cache, nw0, ne0, se0, sw0)

        if rtype == "shed":
            nw1 = pt3(x0, y0, z1)
            ne1 = pt3(x1, y0, z1)
            _add_quad(mesh, cache, nw1, sw0, se0, ne1)
            _add_quad(mesh, cache, ne0, nw0, nw1, ne1)
            _add_tri(mesh, cache, nw0, sw0, nw1)
            _add_tri(mesh, cache, ne0, ne1, se0)
        elif rtype == "gable":
            if w >= d:
                ym = oy + d / 2.0
                rw = pt3(x0, ym, z1)
                re = pt3(x1, ym, z1)
                _add_quad(mesh, cache, rw, sw0, se0, re)
                _add_quad(mesh, cache, re, ne0, nw0, rw)
                _add_tri(mesh, cache, nw0, sw0, rw)
                _add_tri(mesh, cache, se0, ne0, re)
            else:
                xm = ox + w / 2.0
                rn = pt3(xm, y0, z1)
                rs = pt3(xm, y1, z1)
                _add_quad(mesh, cache, rs, se0, ne0, rn)
                _add_quad(mesh, cache, rn, nw0, sw0, rs)
                _add_tri(mesh, cache, ne0, nw0, rn)
                _add_tri(mesh, cache, sw0, se0, rs)
        else:
            # hip（四坡）：正方形退化为四棱锥
            if w >= d:
                inset = d / 2.0
                ym = oy + d / 2.0
                if abs(w - d) < 1e-4:
                    apex = pt3(cx, cy, z1)
                    _add_tri(mesh, cache, sw0, se0, apex)
                    _add_tri(mesh, cache, se0, ne0, apex)
                    _add_tri(mesh, cache, ne0, nw0, apex)
                    _add_tri(mesh, cache, nw0, sw0, apex)
                else:
                    rw = pt3(x0 + inset, ym, z1)
                    re = pt3(x1 - inset, ym, z1)
                    _add_quad(mesh, cache, rw, sw0, se0, re)
                    _add_quad(mesh, cache, re, ne0, nw0, rw)
                    _add_tri(mesh, cache, nw0, sw0, rw)
                    _add_tri(mesh, cache, se0, ne0, re)
            else:
                inset = w / 2.0
                xm = ox + w / 2.0
                rn = pt3(xm, y0 + inset, z1)
                rs = pt3(xm, y1 - inset, z1)
                _add_quad(mesh, cache, rs, se0, ne0, rn)
                _add_quad(mesh, cache, rn, nw0, sw0, rs)
                _add_tri(mesh, cache, ne0, nw0, rn)
                _add_tri(mesh, cache, sw0, se0, rs)

    mesh.Normals.ComputeNormals()
    mesh.Compact()
    return mesh


def to_3dm(deepen: dict, path):
    """需要 rhino3dm（MIT，不需要 Rhino 许可）。Layer 与 UserString 都能带，回校靠 componentId。"""
    import rhino3dm as r3

    model = r3.File3dm()
    model.Settings.ModelUnitSystem = r3.UnitSystem.Meters
    layers = {}
    for name, color in (
        ("archai::mass", (150, 150, 150, 255)),
        ("archai::slab", (30, 30, 150, 255)),
        ("archai::roof", (126, 147, 179, 255)),
    ):
        layer = r3.Layer()
        layer.Name = name
        layer.Color = color
        idx = model.Layers.Add(layer)
        # rhino3dm 9.x 的 Layers.Add 返回 None 而非索引，需回落到当前末位索引。
        layers[name] = idx if isinstance(idx, int) else (len(model.Layers) - 1)

    for c in deepen["components"]:
        ox, oy, oz = c["origin"][0] / MM, c["origin"][1] / MM, c["origin"][2] / MM
        w = c["width"] / MM
        d = c["depth"] / MM
        h = (c.get("heightZ") or c.get("thickness") or 0) / MM
        attrs = r3.ObjectAttributes()
        attrs.LayerIndex = layers["archai::mass" if c["type"] == "mass" else "archai::slab"]
        attrs.Name = c["id"]
        attrs.SetUserString("componentId", c["id"])
        attrs.SetUserString("archaiType", c["type"])
        attrs.SetUserString("elevation_mm", str(c["elevation"]))
        poly = c.get("polygon")
        extrusion = None
        if isinstance(poly, list) and len(poly) >= 3 and h > 0:
            ring = [r3.Point3d(pt[0] / MM, pt[1] / MM, oz) for pt in poly]
            ring.append(ring[0])
            curve = r3.PolylineCurve(ring)
            extrusion = r3.Extrusion.Create(curve, h, True)
        if extrusion is not None:
            model.Objects.AddExtrusion(extrusion, attrs)
        else:
            # rhino3dm 8.35.0 的 Box 只接受 BoundingBox（不是 Plane+尺寸三参），作用域内轴向对齐即可。
            bbox = r3.BoundingBox(r3.Point3d(ox, oy, oz), r3.Point3d(ox + w, oy + d, oz + h))
            brep = r3.Brep.CreateFromBox(r3.Box(bbox))
            model.Objects.AddBrep(brep, attrs)

        roof_mesh = _build_roof_mesh(c, r3)
        if roof_mesh is not None:
            rattrs = r3.ObjectAttributes()
            rattrs.LayerIndex = layers["archai::roof"]
            rattrs.Name = f"{c['id']}_roof"
            rattrs.SetUserString("componentId", c["id"])
            rattrs.SetUserString("archaiType", "roof")
            rattrs.SetUserString("roofType", str(c["roof"]["type"]))
            roof_brep = (
                r3.Brep.CreateFromMesh(roof_mesh, True)
                if hasattr(r3.Brep, "CreateFromMesh")
                else None
            )
            if roof_brep is not None:
                model.Objects.AddBrep(roof_brep, rattrs)
            else:
                model.Objects.AddMesh(roof_mesh, rattrs)

    model.Write(str(path), 6)
    return str(path)