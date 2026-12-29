# Windows 侧建模环境事实（Issue #43）

> 采集时间：2026-12-29，经 `~/.local/bin/win-task` 在 `LAPTOP-T6BI9VDJ` 实测采集。

| # | 项目 | 实测结论 | 关键路径 / 版本 |
| --- | --- | --- | --- |
| 1 | 主机与网络 | LAN 可达，腾讯云中转可通 | `LAPTOP-T6BI9VDJ` · `192.168.31.89`（Mac `win-probe`: LAN 42ms / relay 31ms） |
| 2 | SketchUp | **已安装 Pro 2022**（内置 **Ruby 2.7**，严禁 Ruby 3.x 语法） | `D:\skechuppro\SketchUp.exe` (`22.0.316.108`) · `x64-msvcrt-ruby270.dll` |
| 3 | SketchUp 扩展目录 | **已存在且加载本地未签名 `.rb` 扩展** | `C:\Users\高博川\AppData\Roaming\SketchUp\SketchUp 2022\SketchUp\Plugins` |
| 4 | AutoCAD | 已安装 AutoCAD 2023（简体中文）；`HKCR:\AutoCAD.Application` **不存在** → 维持 DXF R2000 文件级路线 | `D:\AutoCAD\AutoCAD 2023\` (`24.2.53.0`) |
| 5 | Revit | **未安装**（维持 IFC4 / JSON 文件级路线） | — |
| 6 | Rhino | 已安装 Rhino 9（另见 Rhino 8 目录） | `Rhino 9` (`9.1.26314.09001`) · `C:\Program Files\Rhino 8` |
| 7 | Python | Python 3.12.10（默认）+ Python 3.9 / uv CPython 3.11/3.12；`bridge/.venv` 是 Mac 侧同步副本，Windows 独立环境建于 **`C:\ArchAI-Worker\.venv`** | `C:\Users\高博川\AppData\Local\Programs\Python\Python312\python.exe` |
| 8 | 端口 `8000–9999` | 仅占用 `127.0.0.1:8384`（Syncthing）与 `127.0.0.1:9080` → **Worker 固定端口 `8765`** | `http://192.168.31.89:8765` |
| 9 | 其他 3D 工具 | Blender 5.2.1 (`F:\blender\`)、Blender 5.3.0 | 供可选渲染，不属 deepening 主链 |
| 10 | 仓库同步隔离 | `F:\数据\archai-studio` 为 Syncthing 同步目录，Worker 运行产物与虚拟环境**一律放在 `C:\ArchAI-Worker\`** | `C:\ArchAI-Worker\{.venv,runs,sketchup-jobs,token.txt}` |

## 实测边界

- `FlClash Tunnel`（`198.18.0.1`）处于启用状态；未配置额外 `10.10.0.x` WireGuard 网卡（`以太网` 为 `192.168.31.89`，`以太网 2/3` TAP 处于 `Disconnected`）。Mac 侧窄客户端 `worker-client.ts` 同时允许 `10.10.0.0/24`、`192.168.0.0/16` 与 `127.0.0.1`。
- AutoCAD COM 注册表项在当前查询中返回 `False`，不依赖 COM 驱动。
- SketchUp 无无头模式（Trimble 限制），`target="sketchup"` 必须由已登录桌面会话运行 `SketchUp.exe` 才会轮询 `C:\ArchAI-Worker\sketchup-jobs\`。
