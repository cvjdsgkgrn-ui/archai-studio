"""回校：把建模软件读回的模型跟冻结的深化指令比一遍。

口径（照 #47，但只做这台机器能做的部分）：
  1 逐构件匹配只按 componentId，不猜最近邻；
  2 尺寸与标高用绝对容差，不用百分比 —— ±0.000 附近百分比没有意义；
  3 缺失 / 多出 / 尺寸超差 都计入「需重画」，比例 > 30% 判失败；
  4 几何与标高不一致算失败；命名、属性缺失只警告。

不做的事：不算分区面积（DXF/IFC 里没有分区边界），不判「模型好不好看」。
DXF 是 2D 平面、没有 id：验构件数、闭合、z 恒 0、图层归属、平面轮廓，不做逐构件匹配。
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
            # pass 行也带 want：只有「期望 60600 / 偏差 0」放在一起看，
            # 才证明这是量对了而非两个 0 相比。
            rows.append({"id": cid, "judge": "pass", "want": {
                "w": want["width"], "d": want["depth"], "h": want_h, "elev": want["elevation"],
            }, "delta": deltas})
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


def verify_3dm(path: str, deepen: dict, size_tol_mm: int = SIZE_TOL_MM,
               redraw_limit: float = REDRAW_LIMIT) -> dict:
    """Rhino .3dm 逐构件回校：按 UserString('componentId') 匹配，用 BoundingBox 量宽深高与底标高。"""
    import rhino3dm as r3

    model = r3.File3dm.Read(path)
    if model is None:
        return _report(
            [{"id": "file", "judge": "fail", "note": f"无法读取 .3dm 文件：{path}"}],
            {"expected": len(deepen["components"]), "measured": 0, "redraw": len(deepen["components"]),
             "redrawRatio": 1.0, "verdict": "fail"},
            "3dm",
        )

    measured = {}
    for idx, obj in enumerate(model.Objects):
        attrs = obj.Attributes
        cid = attrs.GetUserString("componentId") or attrs.Name or f"obj#{idx}"
        bbox = obj.Geometry.GetBoundingBox()
        measured[cid] = {
            "width": (bbox.Max.X - bbox.Min.X) * MM,
            "depth": (bbox.Max.Y - bbox.Min.Y) * MM,
            "height": (bbox.Max.Z - bbox.Min.Z) * MM,
            "elevation": bbox.Min.Z * MM,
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
            rows.append({"id": cid, "judge": "pass", "want": {
                "w": want["width"], "d": want["depth"], "h": want_h, "elev": want["elevation"],
            }, "delta": deltas})
    for cid in measured.keys() - expected.keys():
        rows.append({"id": cid, "judge": "warn", "note": "多出（模型里有，指令里没有）"})
        redraw += 1

    ratio = redraw / max(1, len(expected))
    total = "fail" if (ratio > redraw_limit or any(r["judge"] == "fail" for r in rows)) else (
        "warn" if any(r["judge"] == "warn" for r in rows) else "pass")
    return _report(rows, {
        "expected": len(expected), "measured": len(measured), "redraw": redraw,
        "redrawRatio": round(ratio, 3), "verdict": total,
    }, "3dm")


def verify_dxf(path: str, deepen: dict) -> dict:
    """DXF 是 2D 平面：验构件数、闭合、z 恒 0、图层、平面轮廓。没有 id，如实说。"""
    import ezdxf

    from .export import plan_layer

    doc = ezdxf.readfile(path)
    polys = list(doc.modelspace().query("LWPOLYLINE"))

    rects, layers, verts = [], {}, set()
    for e in polys:
        pts = [(p[0], p[1]) for p in e.get_points("xy")]
        verts.add(len(pts))
        xs = [p[0] for p in pts] or [0.0]
        ys = [p[1] for p in pts] or [0.0]
        rects.append((min(xs), min(ys), max(xs), max(ys)))
        layers[e.dxf.layer] = layers.get(e.dxf.layer, 0) + 1

    levels = deepen.get("levels") or []
    expected_layers, expected_rects = {}, []
    for c in deepen["components"]:
        layer = plan_layer(c, levels)
        expected_layers[layer] = expected_layers.get(layer, 0) + 1
        x0 = c["origin"][0] / MM
        y0 = c["origin"][1] / MM
        expected_rects.append((x0, y0, x0 + c["width"] / MM, y0 + c["depth"] / MM))

    def _round(rs):
        return sorted(tuple(round(v, 3) for v in r) for r in rs)

    flat = max((abs(float(e.dxf.elevation)) for e in polys), default=0.0)
    thick = max((abs(float(e.dxf.thickness)) for e in polys), default=0.0)
    closed = sum(1 for e in polys if e.closed)
    want = len(deepen["components"])
    got_x1 = max((r[2] for r in rects), default=0.0) * MM
    got_y1 = max((r[3] for r in rects), default=0.0) * MM

    expected_verts = {
        len(c["polygon"]) if isinstance(c.get("polygon"), list) and len(c["polygon"]) >= 3 else 4
        for c in deepen["components"]
    }
    only_rect = expected_verts <= {4}
    rows = [
        {"id": "planCount", "want": want, "got": len(polys),
         "judge": "pass" if len(polys) == want else "fail"},
        {"id": "footprints", "want": "与指令逐块一致", "got": "{0} 块".format(len(rects)),
         "judge": "pass" if _round(rects) == _round(expected_rects) else "fail"},
        {"id": "closed", "want": "全部闭合", "got": "{0}/{1}".format(closed, len(polys)),
         "judge": "pass" if closed == len(polys) else "fail"},
        {"id": "flatness", "want": "z=0 / thickness=0", "got": "z={0:g} / t={1:g}".format(flat, thick),
         "judge": "pass" if flat == 0 and thick == 0 else "fail"},
        {"id": "vertexCount", "want": 4 if only_rect else sorted(expected_verts), "got": sorted(verts),
         "judge": "pass" if (verts <= {4} if only_rect else verts == expected_verts) else "fail"},
        {"id": "layers", "want": ",".join(sorted(expected_layers)), "got": ",".join(sorted(layers)),
         "judge": "pass" if layers == expected_layers else "fail"},
        {"id": "extentX", "want": round(deepen["site"]["width"] / MM, 3), "got": round(got_x1 / MM, 3),
         "judge": "warn" if got_x1 > deepen["site"]["width"] + 1 else "pass"},
        {"id": "extentY", "want": round(deepen["site"]["depth"] / MM, 3), "got": round(got_y1 / MM, 3),
         "judge": "warn" if got_y1 > deepen["site"]["depth"] + 1 else "pass"},
    ]

    audit = doc.audit()
    rows.append({"id": "audit", "want": 0, "got": len(audit.errors),
                 "judge": "pass" if not audit.errors else "fail"})

    verdict = "fail" if any(r["judge"] == "fail" for r in rows) else (
        "warn" if any(r["judge"] == "warn" for r in rows) else "pass")
    return _report(rows, {"verdict": verdict, "note": "DXF 为 2D 平面，无 id：只做聚合校验"}, "dxf")


def _fmt_want(want) -> str:
    """期望值的单行写法。dict 走紧凑格式，避免撑破表格。"""
    if want in (None, "—"):
        return "—"
    if isinstance(want, dict):
        return " ".join(f"{k}={v}" for k, v in want.items())
    return str(want)


def _fmt_delta(delta) -> str:
    """偏差值的单行写法。全 0 是最好读的结论，所以直接写成「全部 0」。"""
    if isinstance(delta, dict):
        if all(abs(float(v)) < 1e-9 for v in delta.values()):
            return "全部 0"
        return " ".join(f"{k}{v:+g}" for k, v in delta.items() if abs(float(v)) > 1e-9)
    return str(delta)


def render(result: dict) -> str:
    """一屏人读结论。"""
    s = result["summary"]
    head = "## 回校：" + result["kind"].upper() + " → " + s["verdict"].upper()
    if result["kind"] in ("ifc", "3dm"):
        head += "　（期望 {expected} / 读回 {measured} / 需重画 {redraw}，比例 {redrawRatio}）".format(**s)
    lines = [head, ""]
    # IFC / 3DM 行里填的是 delta（实测减期望），不是实测值 —— 全 0 表示完全吻合。
    # DXF 行填的确实是实测值。表头照实写，否则看的人会以为「实测 0 米宽」，
    # 把真通过当成假通过（我自己第一次就是这么误读的）。
    if result["kind"] in ("ifc", "3dm"):
        lines.append("| 项 | 期望 | 偏差（实测−期望） | 判定 | 说明 |")
    else:
        lines.append("| 项 | 期望 | 实测 | 判定 | 说明 |")
    lines.append("|---|---|---|---|---|")
    for row in result["rows"]:
        # 偏差优先放「偏差」列，其次才是 got；说明列只放 note。
        if row.get("delta") is not None:
            mid = _fmt_delta(row["delta"])
        else:
            mid = row.get("got", "—")
        lines.append("| {0} | {1} | {2} | {3} | {4} |".format(
            row.get("id", ""), _fmt_want(row.get("want")), mid,
            row.get("judge", ""), row.get("note", "")))
    lines += ["", "容差：尺寸与标高 {size_mm} mm 绝对，需重画上限 {redrawRatio}".format(**result["tol"])]
    return "\n".join(lines)
