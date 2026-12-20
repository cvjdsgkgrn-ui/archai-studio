"""把 archai 的深化指令接到 Rhino / Grasshopper。

链路位置：
  archai 体块 -> deepen 指令 -> [本模块] -> Rhino 里的 GH 定义

本模块只做两件事，不重算几何：
  1. 写一份 Rhino 侧可直接执行的 Python 包（几何全部来自 deepen 指令）
  2. 本机有 Rhino 时，用 rhinocode 把脚本推进去，产出 .gh2

为什么绕一层脚本文件：rhinocode 只接受脚本路径、不接受参数，
配置必须落到脚本同目录的 JSON 里，再由脚本自己读。
"""
from __future__ import annotations

import json
import os
import pathlib
import shutil
import subprocess

RHINO_CLI = "/Applications/Rhino 9.app/Contents/Resources/bin/rhinocode"

RUNNER = '''# -*- coding: utf-8 -*-
"""由 archai bridge 生成，不要手改。配置在 build.config.json。"""
import json
import os
import sys
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
LOG = os.path.join(HERE, "build.log")


def log(*parts):
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(" ".join(str(x) for x in parts) + chr(10))


def m(v):
    return float(v or 0) / 1000.0


def main():
    open(LOG, "w", encoding="utf-8").close()
    with open(os.path.join(HERE, "build.config.json"), encoding="utf-8") as f:
        cfg = json.load(f)
    with open(cfg["deepen"], encoding="utf-8") as f:
        doc = json.load(f)
    comps = doc.get("components") or []
    log("project:", (doc.get("project") or {}).get("name"))
    log("components:", len(comps))

    import Rhino
    from gh2_kit import Kit

    k = Kit()
    cu = k.add("Curve", 60, 160, "archai components")
    curves = []
    for c in comps:
        ox, oy, oz = [m(v) for v in (c.get("origin") or [0, 0, 0])]
        poly = c.get("polygon")
        if isinstance(poly, list) and len(poly) >= 3:
            ring = [Rhino.Geometry.Point3d(m(pt[0]), m(pt[1]), oz) for pt in poly]
            ring.append(ring[0])
            curves.append(Rhino.Geometry.PolylineCurve(ring))
        else:
            w = m(c.get("width"))
            d = m(c.get("depth"))
            curves.append(Rhino.Geometry.PolylineCurve([
                Rhino.Geometry.Point3d(ox, oy, oz),
                Rhino.Geometry.Point3d(ox + w, oy, oz),
                Rhino.Geometry.Point3d(ox + w, oy + d, oz),
                Rhino.Geometry.Point3d(ox, oy + d, oz),
                Rhino.Geometry.Point3d(ox, oy, oz),
            ]))
    log("curves:", k.set_value(cu, curves))

    jn = k.add("Join Curves", 340, 160, "join")
    k.link(cu, k.pins_in(jn)[0])
    bd = k.add("Surface From Boundaries", 620, 160, "surfaces")
    k.link(jn, k.pins_in(bd)[0])
    ex = k.add("Extrude Linear", 900, 160, "extrude")
    k.link(bd, k.pins_in(ex)[0])
    vec = k.add("Vector XYZ", 900, 40, "Z")
    sl = k.add("Slider", 620, 40, "floor height mm")
    k.set_slider(sl, 3000, 0, 60000, 0)
    k.link(sl, k.pins_in(vec)[2])
    k.link(vec, k.pins_in(ex)[1])

    log("solve:", k.solve())
    log("states:", jn.State, bd.State, ex.State)
    out = cfg["out"]
    log("save:", k.save(out), out,
        os.path.getsize(out) if os.path.exists(out) else -1)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        log("ERR:", traceback.format_exc())
'''


def rhino_cli() -> str:
    """找到 rhinocode。找不到就明说，别抛看不懂的错。"""
    explicit = os.environ.get("ARCHAI_RHINO_CLI")
    if explicit and pathlib.Path(explicit).exists():
        return explicit
    if pathlib.Path(RHINO_CLI).exists():
        return RHINO_CLI
    found = shutil.which("rhinocode")
    if found:
        return found
    raise RuntimeError(
        "找不到 rhinocode。设 ARCHAI_RHINO_CLI=/path/to/rhinocode，"
        "或确认 Rhino 9 装在 /Applications/Rhino 9.app。"
    )


def rhino_running() -> bool:
    """Rhino 没起来时 rhinocode 会报 Post timeout，先探一下给明确说法。"""
    try:
        out = subprocess.run([rhino_cli(), "list"], capture_output=True, text=True, timeout=20)
    except Exception:
        return False
    return "rhinocode_remotepipe_" in (out.stdout or "")


def write_package(deepen: dict, dest_dir: str, stem: str = "archai") -> dict:
    """把三件套落到 dest_dir：runner.py + build.config.json + deepen.json + gh2_kit.py。

    不要求 Rhino 在场；产物可以拷到别的机器上跑。
    """
    # Rhino 进程的工作目录不是这里，路径必须绝对
    root = pathlib.Path(dest_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)

    deepen_path = root / (stem + ".deepen.json")
    deepen_path.write_text(json.dumps(deepen, ensure_ascii=False, indent=1), encoding="utf-8")

    kit_src = pathlib.Path(__file__).resolve().parents[2] / "gh" / "rhino" / "gh2_kit.py"
    kit_dst = root / "gh2_kit.py"
    if kit_src.exists():
        shutil.copyfile(kit_src, kit_dst)

    runner = root / "runner.py"
    runner.write_text(RUNNER, encoding="utf-8")

    out = root / (stem + ".gh2")
    cfg = root / "build.config.json"
    cfg.write_text(
        json.dumps({"deepen": str(deepen_path), "out": str(out)}, ensure_ascii=False, indent=1),
        encoding="utf-8",
    )

    return {
        "dir": str(root),
        "runner": str(runner),
        "config": str(cfg),
        "deepen": str(deepen_path),
        "gh2": str(out),
        "kit": str(kit_dst) if kit_dst.exists() else "",
    }


def run_in_rhino(package: dict, timeout: int = 240) -> dict:
    """把 runner 推进 Rhino。返回是否成功、日志、产物路径。

    rhinocode 恒返回 0，只能靠日志里的 save 行判断成败。
    """
    log_path = pathlib.Path(package["dir"]) / "build.log"
    if log_path.exists():
        log_path.unlink()

    proc = subprocess.run(
        [rhino_cli(), "script", package["runner"]],
        capture_output=True, text=True, timeout=timeout,
    )
    # rhinocode 只是把脚本投递给 Rhino 就返回，脚本在 Rhino 里异步跑
    # （体量大时要十几秒）。轮询日志和产物，别立刻下结论。
    import time
    limit = time.time() + timeout
    log = ""
    while time.time() < limit:
        log = log_path.read_text(encoding="utf-8") if log_path.exists() else ""
        if "save:" in log or "ERR:" in log:
            break
        time.sleep(0.5)
    ok = "save: True" in log
    gh2 = package["gh2"] if os.path.exists(package["gh2"]) else ""
    return {
        "ok": ok,
        "returncode": proc.returncode,
        "log": log,
        "gh2": gh2,
        "bytes": os.path.getsize(gh2) if gh2 else 0,
    }
