"""一条可跑的检查：端到端跑完「读库 -> 投影 -> 导三件 -> 回校」，任何一步坏了就非零退出。

不做成测试框架：这是 bridge 的冒烟闸门，跑一次几十秒，失败时直接说哪一步。
用法：python bridge/selfcheck.py [project_id]
"""
from __future__ import annotations

import sys

from archai_bridge import deepen, export, source, verify


def main(project_id: int) -> int:
    geo = source.load_project(project_id)
    doc = deepen.project(geo)
    assert doc["schema"] == "archai-deepen/1", doc["schema"]
    assert doc["components"], "投影出 0 个构件，深化指令没有意义"
    assert doc["levels"], "没有标高，IFC 的 Storey 会缺"
    # 每个构件的 levelId 必须真在 levels 里，否则 IFC 会挂到错的层。
    ids = {lv["id"] for lv in doc["levels"]}
    assert all(c["levelId"] in ids for c in doc["components"]), "构件的 levelId 不在 levels 表里"
    # 面积必须是正的；0 说明几何根本没取到。
    assert doc["summary"]["grossFloorArea"] > 0, "楼板面积为 0"

    out = source.ROOT / "outbox" / "export"
    out.mkdir(parents=True, exist_ok=True)
    stem = "selfcheck-" + str(project_id)
    dxf_path = out / (stem + ".dxf")
    ifc_path = out / (stem + ".ifc")
    dm_path = out / (stem + ".3dm")
    dxf_path.write_text(export.to_dxf(doc), encoding="utf-8")
    ifc_path.write_text(export.to_ifc(doc), encoding="utf-8")
    export.to_3dm(doc, dm_path)
    summary = doc["summary"]
    print("构件 {0} 个（体量 {1} / 楼板 {2}），楼板面积 {3} m²".format(
        summary["componentCount"], summary["massCount"], summary["slabCount"], summary["grossFloorArea"]))
    print("dxf {0} B / ifc {1} B / 3dm {2} B".format(
        dxf_path.stat().st_size, ifc_path.stat().st_size, dm_path.stat().st_size))

    ifc_result = verify.verify_ifc(str(ifc_path), doc)
    dxf_result = verify.verify_dxf(str(dxf_path), doc)
    dm_result = verify.verify_3dm(str(dm_path), doc)
    print(verify.render(ifc_result))
    print()
    print(verify.render(dxf_result))
    print()
    print(verify.render(dm_result))
    failures = [
        r for r in ifc_result["rows"] + dxf_result["rows"] + dm_result["rows"] if r["judge"] == "fail"
    ]
    if failures:
        print("回校失败 " + str(len(failures)) + " 项", file=sys.stderr)
        return 1
    print(
        "回校通过：ifc " + ifc_result["summary"]["verdict"]
        + " / dxf " + dxf_result["summary"]["verdict"]
        + " / 3dm " + dm_result["summary"]["verdict"]
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(int(sys.argv[1]) if len(sys.argv) > 1 else 3))
