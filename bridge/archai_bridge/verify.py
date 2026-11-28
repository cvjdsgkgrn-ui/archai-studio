"""回校：把建模软件读回的模型跟冻结的深化指令比一遍。

口径（照 #47，但只做这台机器能做的部分）：
  1 逐构件匹配只按 componentId，不猜最近邻；
  2 尺寸与标高用绝对容差，不用百分比 —— ±0.000 附近百分比没有意义；
  3 缺失 / 多出 / 尺寸超差 都计入「需重画」，比例 > 30% 判失败；
  4 几何与标高不一致算失败；命名、属性缺失只警告。

不做的事：不算分区面积（DXF/IFC 里没有分区边界），不判「模型好不好看」。
DXF 没有 id，只能做聚合校验，这一点写在断言里，不假装逐构件对得上。
"""
from __future__ import annotations

MM = 1000.0
SIZE_TOL_MM = 50      # 尺寸与标高的绝对容差
REDRAW_LIMIT = 0.30   # 需重画比例上限


def _report(rows, summary, kind):
    return {"kind": kind, "rows": rows, "summary": summary,
            "tol": {"size_mm": SIZE_TOL_MM, "redrawRatio": REDRAW_LIMIT}}


def verify_ifc(path: str, deepen: dict, size_tol_mm: int = SIZE_TOL_MM,
               redraw_limit: float = REDRAW_LIMIT) -> dict:
    """IFC 侧能逐构件对：componentId 写进了 Pset_Archai，几何用 ifcopenshell 读回。"""
    import ifcopenshell
    import ifcopenshell.geom as g

    model = ifcopenshell.open(path)
    settings = g.settings()
    settings.set("use-world-coords", True)

    measured = {}
    for element in model.by_type("IfcElement"):
        shape = g.create_shape(settings, element)
        verts = [float(v) for v in shape.geometry.verts]
        xs, ys, zs = verts[0::3], verts[1::3], verts[2::3]
        cid = None
        for rel in getattr(element, "IsDefinedBy", []) or []:
            definition = getattr(rel, "RelatingPropertyDefinition", None)
            for prop in getattr(definition, "HasProperties", []) or []:
                if prop.Name == "componentId":
                    cid = prop.NominalValue.wrappedValue
        if not cid:
            cid = element.Name or f"#{element.id()}"
        measured[cid] = {
            "width": (max(xs) - min(xs)) * MM,
            "depth": (max(ys) - min(ys)) * MM,
            "height": (max(zs) - min(zs)) * MM,
            "elevation": min(zs) * MM,
        }

    rows = []
    redraw = 0
    expected = {c["id"]: c for c in deepen["components"]}
    for cid, want in expected.items():
        got = measured.get(cid)
        if not got:
            rows.append({"id": cid, "judge": "fail", "note": "缺失（指令里有，模型里没有）"})
            redraw += 1
            continue
        want_h = want.get("heightZ") or want.get("thickness") or 0
        deltas = {
            "width": round(got["width"] - want["width"], 1),
            "depth": round(got["depth"] - want["depth"], 1),
            "height": round(got["height"] - want_h, 1),
            "elevation": round(got["elevation"] - want["elevation"], 1),
        }
        bad = {k: v for k, v in deltas.items() if abs(v) > size_tol_mm}
        if bad:
            redraw += 1
            rows.append({"id": cid, "judge": "fail", "delta": deltas, "note": "尺寸/标高超差"})
        else:
            rows.append({"id": cid, "judge": "pass", "delta": deltas})
    for cid in measured.keys() - expected.keys():
        rows.append({"id": cid, "judge": "warn", "note": "多出（模型里有，指令里没有）"})
        redraw += 1

    ratio = redraw / max(1, len(expected))
    total = "fail" if (ratio > redraw_limit or any(r["judge"] == "fail" for r in rows)) else (
        "warn" if any(r["judge"] == "warn" for r in rows) else "pass")
    return _report(rows, {
        "expected": len(expected), "measured": len(measured), "redraw": redraw,
        "redrawRatio": round(ratio, 3), "verdict": total,
    }, "ifc")


def verify_dxf(path: str, deepen: dict) -> dict:
    """DXF 没有 id：只能验面数、层数、总包络。逐构件比对做不到，如实说。"""
    import ezdxf

    doc = ezdxf.readfile(path)
    faces = list(doc.modelspace().query("3DFACE"))
    xs, ys, zs = [], [], []
    layers = {}
    for face in faces:
        layers[face.dxf.layer] = layers.get(face.dxf.layer, 0) + 1
        for v in (face.dxf.vtx0, face.dxf.vtx1, face.dxf.vtx2, face.dxf.vtx3):
            xs.append(v.x)
            ys.append(v.y)
            zs.append(v.z)

    expected_faces = 6 * len(deepen["components"])
    want_top = max((c["elevation"] + (c.get("heightZ") or c.get("thickness") or 0)) for c in deepen["components"]) / MM
    got_top = max(zs) if zs else 0
    got_x1 = (max(xs) if xs else 0) * MM
    got_y1 = (max(ys) if ys else 0) * MM
    rows = [
        {"id": "faceCount", "want": expected_faces, "got": len(faces),
         "judge": "pass" if len(faces) == expected_faces else "fail"},
        {"id": "topElevation", "want": round(want_top, 3), "got": round(got_top, 3),
         "judge": "pass" if abs(got_top - want_top) < 0.05 else "fail"},
        {"id": "extentX", "want": deepen["site"]["width"] / MM, "got": round(got_x1 / MM, 3),
         "judge": "warn" if got_x1 > deepen["site"]["width"] + 1 else "pass"},
        {"id": "extentY", "want": deepen["site"]["depth"] / MM, "got": round(got_y1 / MM, 3),
         "judge": "warn" if got_y1 > deepen["site"]["depth"] + 1 else "pass"},
        {"id": "layers", "want": "A-MASS/A-SLAB", "got": ",".join(sorted(layers)),
         "judge": "pass" if set(layers) <= {"A-MASS", "A-SLAB"} else "warn"},
    ]
    audit = doc.audit()
    rows.append({"id": "audit", "want": 0, "got": len(audit.errors),
                 "judge": "pass" if not audit.errors else "fail"})
    verdict = "fail" if any(r["judge"] == "fail" for r in rows) else (
        "warn" if any(r["judge"] == "warn" for r in rows) else "pass")
    return _report(rows, {"verdict": verdict, "note": "DXF 无 id，只做聚合校验"}, "dxf")


def render(result: dict) -> str:
    """一屏人读结论。"""
    s = result["summary"]
    head = "## 回校：" + result["kind"].upper() + " → " + s["verdict"].upper()
    if result["kind"] == "ifc":
        head += "　（期望 {expected} / 读回 {measured} / 需重画 {redraw}，比例 {redrawRatio}）".format(**s)
    lines = [head, ""]
    lines.append("| 项 | 期望 | 实测 | 判定 | 说明 |")
    lines.append("|---|---|---|---|---|")
    for row in result["rows"]:
        lines.append("| {0} | {1} | {2} | {3} | {4} |".format(
            row.get("id", ""), row.get("want", "—"), row.get("got", "—"),
            row.get("judge", ""), row.get("note") or row.get("delta") or ""))
    lines += ["", "容差：尺寸与标高 {size_mm} mm 绝对，需重画上限 {redrawRatio}".format(**result["tol"])]
    return "\n".join(lines)
