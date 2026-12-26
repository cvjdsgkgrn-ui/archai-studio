"""深化指令投影：把 archai 的语义模型投影成 archai-deepen/1。

一条规矩：这份文件是派生视图，不是第二套模型。
构件的宽深高、层高、标高全部来自 massing.mjs 的 footprintOf / floorsOf（经 source.py 取回），
这里只做「米 -> 毫米」「Y-up -> Z-up」和命名两件事，不重算任何尺寸。

标高集是按构件实际标高求并集得来的：archai 的 Level 只到「体块基准标高」这一层，
上层楼板共用一个 Level。IFC 的 Storey 必须逐层，所以投影层把逐层标高展开成独立 level，
能对上 archai 原 Level 的沿用它的 id，对不上的按标高补，id 稳定可复现。
"""
from __future__ import annotations

SCHEMA = "archai-deepen/1"
MM = 1000.0


def _mm(value) -> int:
    return int(round(float(value or 0) * MM))


def _level_name(elevation_mm: int) -> str:
    """与 levelstore.mjs 的 levelName() 同写法：±0.000 / +3.600 / -3.000。"""
    if elevation_mm == 0:
        return "±0.000"
    sign = "+" if elevation_mm > 0 else "-"
    return sign + format(abs(elevation_mm) / MM, ".3f")


def _poly_mm(poly) -> list[list[int]] | None:
    if not isinstance(poly, list) or len(poly) < 3:
        return None
    out = []
    for pt in poly:
        if isinstance(pt, dict) and "x" in pt and "y" in pt:
            out.append([_mm(pt["x"]), _mm(pt["y"])])
        elif isinstance(pt, (list, tuple)) and len(pt) >= 2:
            out.append([_mm(pt[0]), _mm(pt[1])])
        else:
            return None
    return out


def _raw_components(geo: dict):
    """构件从 Node 已经算好的逐层几何展开，这里只换单位、不重算。"""
    out = []
    for block in geo.get("blocks", []):
        block_id = str(block.get("id") or "")
        label = block.get("label") or block_id
        for floor in block.get("floors") or []:
            slab = {
                "id": block_id + ".slab." + str(floor["index"]),
                "type": "slab",
                "name": label + " 楼板 " + str(floor["index"]),
                "archaiLevelId": block.get("levelId") or "",
                "elevation": _mm(floor["bottom"]),
                "width": _mm(floor["width"]),
                "depth": _mm(floor["depth"]),
                "thickness": _mm(block.get("slabThickness") or 0.2),
                "origin": [_mm(floor["x"]), _mm(floor["y"]), _mm(floor["bottom"])],
                "source": {"blockId": block_id, "zoneId": block.get("zone_id") or "", "floor": floor["index"]},
            }
            poly = _poly_mm(floor.get("polygon"))
            if poly:
                slab["polygon"] = poly
            if floor.get("area") is not None:
                slab["area"] = round(float(floor["area"]), 2)
            out.append(slab)
        first = (block.get("floors") or [{}])[0]
        mass = {
            "id": block_id + ".mass",
            "type": "mass",
            "name": label,
            "archaiLevelId": block.get("levelId") or "",
            "elevation": _mm(block.get("baseElev")),
            "width": _mm(first.get("width")),
            "depth": _mm(first.get("depth")),
            "heightZ": _mm(block.get("mH")),
            "origin": [_mm(first.get("x")), _mm(first.get("y")), _mm(block.get("baseElev"))],
            "source": {"blockId": block_id, "zoneId": block.get("zone_id") or "", "floor": 0},
        }
        first_poly = _poly_mm(first.get("polygon"))
        if first_poly:
            mass["polygon"] = first_poly
            mass["isPolygon"] = True
        if first.get("area") is not None:
            mass["area"] = round(float(first["area"]), 2)
        rot_deg = block.get("rotDeg")
        if isinstance(rot_deg, (int, float)) and abs(float(rot_deg)) >= 0.01:
            mass["rotDeg"] = round(float(rot_deg), 1)
        roof = block.get("roof")
        if isinstance(roof, dict) and roof.get("type") in ("shed", "gable", "hip"):
            rh_mm = _mm(roof.get("height") or 0)
            if rh_mm > 50:
                mass["roof"] = {"type": roof["type"], "height": rh_mm}
        out.append(mass)
    return out

def project(geo: dict) -> dict:
    """geo = source.load_project() 的结果。返回 deepen 指令（声明终态，重跑幂等）。"""
    comps = _raw_components(geo)
    archai_levels = {_mm(lv["elevation"]): lv for lv in geo.get("levels", [])}

    elevations = sorted({c["elevation"] for c in comps})
    levels = []
    level_of = {}
    used = set()
    for i, elev in enumerate(elevations):
        source_level = archai_levels.get(elev)
        lid = (source_level or {}).get("id") or ("F" + str(i + 1))
        if lid in used:
            lid = "F" + str(i + 1)
        used.add(lid)
        level_of[elev] = lid
        levels.append({
            "id": lid,
            "name": (source_level or {}).get("name") or _level_name(elev),
            "elevation": elev,
            "kind": (source_level or {}).get("kind")
                    or ("ground" if elev == 0 else ("above" if elev > 0 else "below")),
            "archaiLevelId": (source_level or {}).get("id") or "",
        })

    components = []
    for c in comps:
        c = dict(c)
        c["levelId"] = level_of[c["elevation"]]
        components.append(c)

    site = geo.get("site") or {}
    slab_area = sum(
        float(c["area"]) if c.get("area") is not None else (c["width"] * c["depth"]) / (MM * MM)
        for c in components
        if c["type"] == "slab"
    )
    return {
        "schema": SCHEMA,
        "units": {"length": "mm", "area": "m2", "angle": "deg", "upAxis": "Z"},
        "provenance": "from-massing" if geo.get("source", {}).get("massingId") else "unverified",
        "project": geo.get("project", {}),
        "source": geo.get("source", {}),
        "site": {
            "width": _mm(site.get("width")),
            "depth": _mm(site.get("depth")),
            "area": round(float(site.get("area") or 0), 2),
        },
        "levels": levels,
        "components": components,
        "summary": {
            "componentCount": len(components),
            "massCount": sum(1 for c in components if c["type"] == "mass"),
            "slabCount": sum(1 for c in components if c["type"] == "slab"),
            "grossFloorArea": round(slab_area, 2),
        },
        "steps": [
            {"type": "mass", "actions": ["建矩形底面（width x depth）", "沿 Z 拉伸 heightZ", "打组并命名 id", "写属性集"]},
            {"type": "slab", "actions": ["建矩形底面（width x depth）", "沿 Z 拉伸 thickness", "挂在 levelId 上", "写属性集"]},
        ],
    }


def render_markdown(deepen: dict) -> str:
    """人读作业单：同一份数据的另一个投影，不另算一遍。"""
    lines = [
        "# 深化作业单 · " + str(deepen["project"].get("name", "")),
        "",
        "- schema：`" + deepen["schema"] + "`（长度 " + deepen["units"]["length"]
        + "，Z 轴向上）",
        "- 构件：{0} 个（体量 {1} / 楼板 {2}）".format(
            deepen["summary"]["componentCount"], deepen["summary"]["massCount"], deepen["summary"]["slabCount"]),
        "- 楼板面积合计：{0} m²".format(deepen["summary"]["grossFloorArea"]),
        "- 来源：{0}　状态：{1}".format(deepen["source"].get("geometry"), deepen["provenance"]),
        "",
        "## 标高",
        "",
        "| id | 名称 | 标高 (mm) |",
        "|---|---|---|",
    ]
    for level in deepen["levels"]:
        lines.append("| {0} | {1} | {2} |".format(level["id"], level["name"], level["elevation"]))

    lines += ["", "## 构件（按建模顺序）", "",
              "| id | 类型 | 宽 | 深 | 高/厚 | 底标高 | 原点 (x, y, z) |",
              "|---|---|---|---|---|---|---|"]
    for c in deepen["components"]:
        high = c.get("heightZ") or c.get("thickness") or 0
        lines.append("| {0} | {1} | {2} | {3} | {4} | {5} | {6}, {7}, {8} |".format(
            c["id"], c["type"], c["width"], c["depth"], high, c["elevation"],
            c["origin"][0], c["origin"][1], c["origin"][2]))
    lines += ["", "## 动作模板", ""]
    for step in deepen["steps"]:
        lines.append("- **" + step["type"] + "**：" + "；".join(step["actions"]))
    lines += ["", "> 长度单位毫米，面积平方米。逐层楼板已按退台轮廓给出，不要再用首层轮廓复制。", ""]
    return "\n".join(lines)