# bridge —— archai 与建模软件之间的桥

把 archai 的体块变成建模软件能接手的文件，再把结果读回校验。

**几何真源永远是 `@archai/core`（编译产物 `packages/core/dist/`）。** Python 不重算尺寸、层高、层数，
只调 Node 一次性拿 JSON，再读 SQLite 的项目与分区。所以 bridge 出的图和 archai 屏上看到的
永远是同一份几何，不会出现两套坐标。

## 装

```bash
python3.14 -m venv .venv
.venv/bin/pip install -i https://pypi.tuna.tsinghua.edu.cn/simple -r bridge/requirements.txt
```

主仓 `package.json` 不加任何依赖，`npm test` 不受影响；没装这些依赖的机器照常跑 archai。

## 用

```bash
# 命令行自检（出三件文件、回校）。bridge 不是安装包，必须把 bridge/ 放进 PYTHONPATH。
PYTHONPATH=bridge .venv/bin/python -m bridge.selfcheck 3

# 当 MCP 服务跑（stdio），同样要 PYTHONPATH=bridge
PYTHONPATH=bridge .venv/bin/python -m archai_bridge.mcp_server
```

四个 MCP 工具：

| 工具 | 干什么 |
|---|---|
| `archai_projects` | 列出本机库里的项目与几何来源 |
| `archai_deepen` | 项目 → `archai-deepen/1` 指令 + 人读作业单（不落盘） |
| `archai_export` | 指令 → DXF（2D 平面）/ IFC / `.3dm`（体量），写进 `outbox/export/` |
| `archai_verify` | 读回刚导出的文件给判定表（IFC 逐构件 / DXF 验 2D 平面） |

## 接进 DSH

在 `~/.dsh/profiles/<profile>/cordis.patch.yml` 的插件列表里加一条，只监听本机：

```yaml
    - id: mcp-archai-bridge
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: archai-bridge
        transport: stdio
        command: <仓库路径>/bridge/.venv/bin/python
        args: [ '-m', 'archai_bridge.mcp_server' ]
        env:
          ARCHAI_ROOT: <仓库路径>
          PYTHONPATH: <仓库路径>/bridge
        failOnStartupError: false
```

## 三种格式的边界（实测，不是推理）

| 格式 | 谁写的 | 能带语义吗 | 验收 |
|---|---|---|---|
| DXF R2000（2D 平面） | 本仓手写，零依赖 | 不能，只有图层名（`A-MASS-<层>` / `A-SLAB-<层>`） | `ezdxf` 读回 + audit + 验闭合/平面/轮廓 |
| IFC4 子集 | 本仓手写，零依赖 | 能，`Pset_Archai` 带 componentId | `ifcopenshell` 读几何 + 逐构件比对 |
| `.3dm`（体量） | `rhino3dm`（MIT，不需 Rhino 许可） | 能，`UserString` 带 componentId | 同源自校 + 人开 Rhino 复验 |

分工：DXF 只给 CAD 画平面（z 恒 0，按楼层分图层），三维体量只走 `.3dm`（Brep）与 IFC（ExtrudedAreaSolid）。
2026-12-02 起 DXF 不再写 3DFACE。

三个已经踩过的坑，改代码前先读：

1. `IfcSite` 有 **14 个属性**，少写一个解析器会静默丢掉后面所有实例，只报一句 Syntax error。
2. `IfcSlab` / `IfcBuildingElementProxy` 各 **9 个属性**；漏掉 `ObjectType` 会让 `Representation`
   落到错误位置 —— 文件能读、校验不报错，但几何是空的。
3. 中文必须走 `\X2\<UTF-16BE hex>\X0\`，裸 UTF-8 会被静默吞成空串。

## 不做的事

- 不驱动 SketchUp / AutoCAD / Rhino（本机没有这些软件，驱动只能在电脑本地运行）。
- 不写墙和柱：没有那样的输入就不凭空造几何（ADR-0004）。
- 不判「设计好不好」：回校判的是尺寸与标高对不对，不是方案质量。
## 接 Rhino / Grasshopper（第 5 个工具）

`archai_grasshopper` 把同一个 deepen 指令喂给 Rhino，产出 Grasshopper 定义。

```bash
# MCP 里调：
#   archai_grasshopper(project_id=3, stem='theater')

# 或直接跑底层：
python3 -c "import sys; sys.path.insert(0,'bridge')
from archai_bridge import source, deepen, grasshopper
doc = deepen.project(source.load_project(3))
pkg = grasshopper.write_package(doc, 'outbox/grasshopper', 'theater')
print(grasshopper.run_in_rhino(pkg))"
```

产出一个包（`outbox/grasshopper/`）：

| 文件 | 作用 |
|---|---|
| `runner.py` | Rhino 侧执行脚本 |
| `build.config.json` | 指向 deepen 与输出 .gh2 的绝对路径 |
| `theater.deepen.json` | 几何真源快照 |
| `gh2_kit.py` | GH2 工具模块（随包带） |
| `theater.gh2` | 跑出来的 Grasshopper 2 定义 |

**几何一个数都不在 Python 里算。** 宽深高、标高、原点全部来自 deepen 指令，
本模块只做「毫米 -> 米」和「按构件摆矩形」。

### 四个坑

1. **rhinocode 不吃 `--` 后的参数**，配置只能落成脚本同目录的 JSON，由脚本自己读。
2. **Rhino 进程拿不到调用方的环境变量**，同样靠配置文件传。
3. **相对路径会失效**——Rhino 的工作目录不是项目根，必须用绝对路径。
4. **rhinocode 返回 0 只代表投递成功**，脚本在 Rhino 里异步跑；要轮询日志里的 `save:` 行才算完。
