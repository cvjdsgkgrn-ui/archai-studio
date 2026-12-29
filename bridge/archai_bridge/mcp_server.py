"""archai bridge 的 MCP 服务：让 Agent 直接读 archai 的几何、出深化指令、导出三种文件、回校。

四个工具，只做这一条链路，不铺开成通用 CAD 平台：
  archai_projects  —— 列出本机库里的项目和它们的几何来源
  archai_deepen    —— 项目 -> archai-deepen/1 指令 + 人读作业单
  archai_export    —— 指令 -> DXF（2D 平面）/ IFC / .3dm（体量），写进 outbox/export/
  archai_verify    —— 读回刚导出的文件，逐构件比对，给判定

启动：python -m archai_bridge.mcp_server   （stdio）
"""
from __future__ import annotations

import json
import pathlib
import sqlite3

from mcp.server.mcpserver import MCPServer

from . import deepen as deepen_mod
from . import grasshopper as gh_mod
from . import export as export_mod
from . import source as source_mod
from . import verify as verify_mod

server = MCPServer(
    name="archai-bridge",
    instructions="把 archai 的体块变成建模软件能接手的文件，并把结果读回校验。几何真源永远是 @archai/core（packages/core/dist）。",
)


def _out_dir() -> pathlib.Path:
    path = source_mod.ROOT / "outbox" / "export"
    path.mkdir(parents=True, exist_ok=True)
    return path


@server.tool(description="列出本机 archai 库里的项目：id、名字、有没有分区/体块。不读凭据。")
def archai_projects() -> str:
    conn = sqlite3.connect(f"file:{source_mod.DB}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            "SELECT p.id, p.name, "
            "(SELECT COUNT(*) FROM zonings z WHERE z.project_id = p.id AND TRIM(z.zones) NOT IN ('','[]')) AS zonings, "
            "(SELECT COUNT(*) FROM massings m WHERE m.project_id = p.id AND TRIM(m.blocks) NOT IN ('','[]')) AS massings "
            "FROM projects p ORDER BY p.id"
        ).fetchall()
    finally:
        conn.close()
    return json.dumps([dict(r) for r in rows], ensure_ascii=False, indent=1)


@server.tool(description="把一个项目投影成 archai-deepen/1 深化指令（毫米、Z 轴向上）和人读作业单，不落盘。")
def archai_deepen(project_id: int, with_markdown: bool = False) -> str:
    geo = source_mod.load_project(project_id)
    doc = deepen_mod.project(geo)
    if with_markdown:
        return json.dumps(doc, ensure_ascii=False, indent=1) + chr(10) + chr(10) + "---" + chr(10) + chr(10) + deepen_mod.render_markdown(doc)
    return json.dumps(doc, ensure_ascii=False, indent=1)


@server.tool(description="导出 DXF / IFC / 3dm 到 outbox/export/。DXF 是 2D 平面（按楼层分图层），体量在 3dm 与 IFC。formats 选 dxf、ifc、3dm 或 all，返回文件路径与字节数。")
def archai_export(project_id: int, formats: str = "all", stem: str = "") -> str:
    geo = source_mod.load_project(project_id)
    doc = deepen_mod.project(geo)
    name = stem or f"project-{project_id}"
    out = _out_dir()
    wanted = {"dxf", "ifc", "3dm"} if formats.strip().lower() == "all" else {
        f.strip().lower() for f in formats.split(",") if f.strip()
    }
    made = {}
    if "dxf" in wanted:
        path = out / f"{name}.dxf"
        path.write_text(export_mod.to_dxf(doc), encoding="utf-8")
        made["dxf"] = {"path": str(path), "bytes": path.stat().st_size}
    if "ifc" in wanted:
        path = out / f"{name}.ifc"
        path.write_text(export_mod.to_ifc(doc), encoding="utf-8")
        made["ifc"] = {"path": str(path), "bytes": path.stat().st_size}
    if "3dm" in wanted:
        path = out / f"{name}.3dm"
        export_mod.to_3dm(doc, path)
        made["3dm"] = {"path": str(path), "bytes": path.stat().st_size}
    deepen_json = out / f"{name}.deepen.json"
    deepen_json.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    made["deepen"] = {"path": str(deepen_json), "bytes": deepen_json.stat().st_size}
    md = out / f"{name}.deepen.md"
    md.write_text(deepen_mod.render_markdown(doc), encoding="utf-8")
    made["markdown"] = {"path": str(md), "bytes": md.stat().st_size}
    return json.dumps({"project": project_id, "summary": doc["summary"], "files": made}, ensure_ascii=False, indent=1)


@server.tool(description="回校：读回 IFC 或 Rhino .3dm 逐构件比对，或读回 DXF 验 2D 平面（数量/闭合/图层/轮廓）。fmt 选 ifc、3dm 或 dxf。")
def archai_verify(project_id: int, fmt: str = "ifc", stem: str = "") -> str:
    geo = source_mod.load_project(project_id)
    doc = deepen_mod.project(geo)
    name = stem or f"project-{project_id}"
    kind = fmt.strip().lower()
    path = _out_dir() / f"{name}.{kind}"
    if not path.exists():
        return json.dumps({"error": f"找不到 {path}，先跑 archai_export"}, ensure_ascii=False)
    verifiers = {"ifc": verify_mod.verify_ifc, "3dm": verify_mod.verify_3dm, "dxf": verify_mod.verify_dxf}
    fn = verifiers.get(kind)
    if fn is None:
        return json.dumps({"error": f"不支持的回校格式：{fmt}（可选 ifc / 3dm / dxf）"}, ensure_ascii=False)
    result = fn(str(path), doc)
    return verify_mod.render(result) + chr(10) + chr(10) + "```json" + chr(10) + json.dumps(result, ensure_ascii=False, indent=1) + chr(10) + "```"


@server.tool(description="把项目投影成 Grasshopper 定义：写一套 Rhino 侧脚本包，并在本机 Rhino 里跑出 .gh2。Rhino 没开时只落包不执行。几何全部来自 deepen 指令。")
def archai_grasshopper(project_id: int, stem: str = "", run: bool = True) -> str:
    geo = source_mod.load_project(project_id)
    doc = deepen_mod.project(geo)
    name = stem or ("project-" + str(project_id))
    pkg = gh_mod.write_package(doc, str(_out_dir().parent / "grasshopper"), name)
    result = {"project": project_id, "summary": doc["summary"], "package": pkg}
    if run:
        if not gh_mod.rhino_running():
            result["ran"] = False
            result["note"] = "Rhino 没在跑，已落包未执行；打开 Rhino 后再调一次。"
        else:
            result["ran"] = True
            result["result"] = gh_mod.run_in_rhino(pkg)
    else:
        result["ran"] = False
    return json.dumps(result, ensure_ascii=False, indent=1)


def main() -> None:
    server.run("stdio")


if __name__ == "__main__":
    main()