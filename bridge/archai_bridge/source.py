"""从 archai 取几何。

纪律：几何只有一份真源（@archai/core，编译产物在 packages/core/dist/）。
Python 侧不重算尺寸、不重算层高、不猜层数，只调 Node 一次性拿 JSON，再读 SQLite 的项目与分区。

2026-12-02：真源从 server/src/services/massing.mjs 迁到 packages/core。
算法本身是逐字节等价搬迁（有快照基准为证），所以 bridge 出的图与屏上看到的一致。
"""
from __future__ import annotations

import json
import os
import pathlib
import shutil
import sqlite3
import subprocess

ROOT = pathlib.Path(os.environ.get("ARCHAI_ROOT", pathlib.Path(__file__).resolve().parents[2]))
DB = pathlib.Path(os.environ.get("ARCHAI_DB", ROOT / "data" / "archai.sqlite"))

# Node 只做一件事：把分区/体块过一遍既有的 normalize 与 derive，吐出同一个 JSON。
# 这段脚本不落盘、不留状态，跑完即退。
NODE_ONESHOT = """
import { deriveBlocks, normalizeBlocks, footprintOf, floorsOf, gfaOf, siteOf, deriveLevels } from './packages/core/dist/index.js';
let buf = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) buf += chunk;
const { zoning, blocks, brief } = JSON.parse(buf);
let site, out;
if (Array.isArray(blocks) && blocks.length) {
  site = siteOf(zoning || {});
  out = normalizeBlocks(blocks, site);
} else {
  const derived = deriveBlocks(zoning || { zones: [] }, brief || '');
  site = derived.site;
  out = normalizeBlocks(derived.blocks, site);
}
// 逐层轮廓与累计标高在这里就算好：Python 只做单位换算，不重写 footprintOf/floorsOf。
// 两份算法各写一遍必然漂移，所以只留 Node 这一份。
const expanded = out.map((block) => ({
  ...block,
  floors: floorsOf(block).map((floor) => {
    const fp = footprintOf(block, floor.index);
    return {
      index: floor.index,
      height: floor.height,
      bottom: block.baseElev + floor.bottom,
      top: block.baseElev + floor.top,
      width: fp.w,
      depth: fp.d,
      x: fp.ox,
      y: fp.oy,
      area: fp.area,
      ...(fp.polygon && fp.polygon.length >= 3 ? { polygon: fp.polygon } : {}),
    };
  }),
  gfa: gfaOf(block),
}));
process.stdout.write(JSON.stringify({ site, blocks: expanded, levels: deriveLevels(out) }));
"""


def _connect() -> sqlite3.Connection:
    if not DB.exists():
        raise SystemExit(f"找不到数据库：{DB}（用 ARCHAI_DB 指定）")
    conn = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def _one(conn, sql, *params):
    row = conn.execute(sql, params).fetchone()
    return dict(row) if row else None


def _json(value, fallback):
    try:
        return json.loads(value) if value else fallback
    except json.JSONDecodeError:
        return fallback


# MCP 客户端常以精简 env 启动，PATH 里可能没有 node（本机 node 在 ~/.local/bin）。
# 先认 ARCHAI_NODE，再搜 PATH，最后试几个已知落点 —— 找不到就明说，别让 subprocess 抛一个看不懂的错。
_NODE_HINTS = ("~/.local/bin/node", "/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node")


def node_binary() -> str:
    explicit = os.environ.get("ARCHAI_NODE")
    if explicit and pathlib.Path(explicit).exists():
        return explicit
    found = shutil.which("node")
    if found:
        return found
    for hint in _NODE_HINTS:
        path = pathlib.Path(os.path.expanduser(hint))
        if path.exists():
            return str(path)
    raise SystemExit(
        "找不到 node（Node >= 22）。设 ARCHAI_NODE=/path/to/node 再试。当前 PATH="
        + str(os.environ.get("PATH"))
    )


def node_geometry(zoning: dict, blocks=None, brief: str = "") -> dict:
    """把几何交给 Node，拿回 {site, blocks, levels}。Python 不参与计算。"""
    payload = json.dumps({"zoning": zoning, "blocks": blocks, "brief": brief}, ensure_ascii=False)
    proc = subprocess.run(
        [node_binary(), "--input-type=module", "-e", NODE_ONESHOT],
        cwd=ROOT, input=payload.encode("utf-8"), capture_output=True,
    )
    if proc.returncode != 0:
        raise SystemExit("Node 几何失败：\n" + proc.stderr.decode("utf-8", "replace")[-2000:])
    return json.loads(proc.stdout.decode("utf-8"))


def load_project(project_id: int) -> dict:
    """项目 + 几何。有体块用体块，没体块从最新分区推导，两者都走同一条 Node 路径。"""
    conn = _connect()
    try:
        project = _one(conn, "SELECT id, name, brief FROM projects WHERE id = ?", project_id)
        if not project:
            raise SystemExit(f"项目 {project_id} 不存在")
        zoning = _one(
            conn,
            "SELECT id, zones, site_w, site_d, site_area, revision FROM zonings "
            "WHERE project_id = ? AND TRIM(zones) NOT IN ('', '[]') ORDER BY id DESC LIMIT 1",
            project_id,
        )
        massing = _one(
            conn,
            "SELECT id, blocks, levels, rules FROM massings "
            "WHERE project_id = ? AND TRIM(blocks) NOT IN ('', '[]') ORDER BY id DESC LIMIT 1",
            project_id,
        )
    finally:
        conn.close()

    zone_row = dict(zoning) if zoning else {"zones": json.dumps([]), "site_w": 80, "site_d": 60}
    zone_row["zones"] = _json(zone_row.get("zones"), [])
    blocks = _json(massing.get("blocks"), []) if massing else None
    geo = node_geometry(zone_row, blocks, project.get("brief") or "")

    levels = geo.get("levels") or []
    if massing:
        saved = _json(massing.get("levels"), [])
        if saved:
            levels = saved
    return {
        "project": {"id": project["id"], "name": project["name"] or f"项目 {project['id']}"},
        "source": {
            "zoningId": zone_row.get("id"),
            "massingId": massing.get("id") if massing else None,
            "geometry": "massing.blocks" if blocks else "derived-from-zoning",
        },
        "site": geo["site"],
        "blocks": geo["blocks"],
        "levels": levels,
    }