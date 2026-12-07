---
tags: [rhino, mcp, agent, 调研, 2026-12]
date: 2026-12-04
updated: 2026-12-04
---

# 智能体接入 Rhino：全景调研（2026-12-04）

范围：把 AI Agent / MCP 客户端接到 Rhino 与 Grasshopper 的全部主流路径——官方一条、社区若干。
本机事实优先，网络资料标来源。

## 0. 本机实测结论（先说能用的）

| 项 | 状态 |
|---|---|
| Rhino 版本 | `/Applications/Rhino 9.app` = **9.1**（RhCore 内已带 `RhinoAI.rhp`） |
| 官方插件 | 已随 Rhino 9 预装：`.../ManagedPlugIns/RhinoAI.rhp`，含 `router/osx-arm64/rhino-mcp-router` |
| 插件注册 | `~/Library/Application Support/McNeel/Rhinoceros/9.0/Plug-ins/RhinoAI (2668d7ed-f507-4a68-8295-8172147a0e39)` |
| Rhino 进程 | 正在运行（pid 75934） |
| MCP 端口 10500 | **未监听** → Rhino 里的 `MCPStart` 还没执行 |
| Grasshopper | 已装（b45a29b1-…），GH1 |
| DSH 侧 | 尚无 rhino MCP server 条目；本仓 `dsh-win-dispatch` 用 streamable-HTTP 自建 MCP 客户端，是可复用的接入范式 |

结论：**机器条件已经齐了，只差三步**——Rhino 里跑 `MCPStart`、`MCPConnect` 拿配置、把 router 接到 DSH。

## 1. 官方路线：Rhino MCP Platform（mcneel/RhinoAI）

- 仓库：https://github.com/mcneel/RhinoAI （MIT，C#，437★，2026-12-03 仍在更新）
  旧名 `mcneel/RhinoMCP`（仓库 `mcneel/RhinoMCP` 的 description 即为 "old repo name for RhinoAI"）。
- 文档站：https://mcneel.github.io/RhinoAI/docs/
- 产品页：https://www.rhino3d.com/ （「在 Rhino 中使用 AI」板块）

### 1.1 架构（三段式）

```
MCP 客户端  ──stdio──▶  rhino-mcp-router  ──IPC──▶  RhinoAI.rhp（宿主在 Rhino 进程内）
(Claude/Codex/             （独立可执行，         （MCPStart 打开的 Bridge，
 Copilot/Gemini/           每个客户端各起一个）      操作当前文档 + GH 画布）
 LM Studio/DSH)
```

- **router 是 stdio MCP server**，本身不操作 Rhino；它通过 `~/Library/Application Support/McNeel/Rhinoceros/ai/listeners` 下的监听点发现正在跑的 Rhino 实例（本机实测该目录被沙箱拒绝写入时 router 直接抛 `System.UnauthorizedAccessException` —— 说明这是它的固定路径）。
- 支持**多开 Rhino**：每个 Rhino 一个 listener，router 按 `--default-version 8|9` 选版本；多实例靠窗口/文档区分。
- router 内嵌 sqlite，用于 slot / 会话状态（strings 里可见 `SlotStore`、`sqlite3_*`）。

### 1.2 Rhino 侧命令

| 命令 | 作用 |
|---|---|
| `MCPStart` | 起内置 MCP Bridge（端口默认 **10500**） |
| `MCPConnect` | 打印**针对当前客户端**的配置片段（含 `--default-version`、端口），是最省事的接入入口 |
| `MCPStatus` | 看端口、文档、已连接客户端 |

### 1.3 客户端接法（官方文档实测摘录）

Codex（`~/.codex/config.toml`）：

```toml
[mcp_servers.rhino]
command = "rhino-mcp-router"
args = ["--default-version", "9"]
```

Claude Code：在 Rhino 跑 `MCPConnect`，把给出的提示词粘进会话；或
`claude mcp add`；官方还提供了 `cc-plugin/`（`/plugin marketplace add mcneel/RhinoAI`），
内含 MCP server 声明 + `/rhino-mcp:scene`、`/rhino-mcp:snapshot` 两个命令 +
`rhino-modeller` / `rhino-inspector` / `rhino-drafter` / `rhino-organizer` / `rhino-teacher` /
`grasshopper-scripter` / `grasshopper-reviewer` / `grasshopper-teacher` 八个子代理。

Claude Desktop：装 `connector.mcpb`（Releases 提供），它会代装 Rhino 插件。
LM Studio / 任意 MCP 客户端：`MCPConnect` 的 mcp.json 页签，粘进 `~/.lmstudio/mcp.json`。
Copilot / Gemini CLI：同一份 router 配置。

### 1.4 能力面（官方文档 + router 二进制 strings 双向印证）

router 里可直接确认的工具名：`g1_apply_graph`、`g1_solve_graph`、`g2_apply_graph`（GH2）、
`run_csharp`、`get_selection`、`set_selection`、`set_camera`、`zoom_to_object`、`zoom_to_layer`、
`save_doc`、`close_doc`、`ask_user`、`delegate_exec`。

对应用法（文档侧）：

- **读**：文档结构、选中集、视口截图（AI 能"看"画面）、图层/材质/属性。
- **写**：建模、按参考图/草图生成几何、指定/批量赋图层。
- **Grasshopper**：在现有画布上增删组件、连线、设滑块、求解并读输出；GH1→GH2 迁移。
- **脚本逃生舱**：`run_csharp` + RhinoCommon，等价于"什么都能干"（也是主要的原创能力来源）。
- **多文档/外部进程**：在 Rhino 之外工作时可启停 Rhino、开关文件、协调多个 Rhino 会话、Rhino 崩了 router 仍活着。

### 1.5 已知限制（官方文档明写）

- GH2 工具（`gh2_*`）只在 Rhino 9 WIP/BETA 可用；GH1 与 GH2 并存期间要指定版本。
- **Intel Mac 不支持**；必须 .NET（非 .NET Framework）；Rhino 8 需 8.20+ 且 `SetDotNetRuntime` 为 NETCore。
- 本地开源模型（LM Studio + Qwen3 起）工具调用明显弱于托管大模型，文档直言"会更多重试、长链推理更差、偶尔干脆不调工具"；16GB 内存起步，上下文要拉满（光工具列表就很长）。
- 一个客户端同时只连一个 Rhino 实例最稳；多实例要给不同 router 参数。

## 2. 社区路线（可互为备胎，按成熟度排序）

| 项目 | ★ | 语言 | 关键点 |
|---|---|---|---|
| [jingcheng-chen/rhinomcp](https://github.com/jingcheng-chen/rhinomcp) | **1265** | Python | 社区事实标准。`uvx rhinomcp@latest` 起 stdio server；Rhino 侧装 `rhinomcp` 包后跑 `mcpstart`，**TCP 桥 1999–2008**（多开自动顺延，`-mcpstart Port=2000` 钉端口，或 `RHINO_MCP_PORT` 环境变量）。工具体系：几何增改、布尔/放样/挤出、图层属性、视口捕获、度量分析、**执行任意 Rhino 命令 / RhinoScript-Python / RhinoCommon C#**、GH 组件检索-布点-连线-设值-求解-一次成型。带 undo 分组（`begin/end_undo_group`，一次 Agent 回合 = 一步撤销）。要求 Rhino 8.20+ / .NET 8，**同一时刻只跑一个 server 进程**。 |
| [veoery/GH_mcp_server](https://github.com/veoery/GH_mcp_server) | 33 | - | 直接对 Rhino + GH 双通道 |
| [TheKingHippopotamus/GOLEM-3DMCP-Rhino-](https://github.com/TheKingHippopotamus/GOLEM-3DMCP-Rhino-) | 16 | - | 105 工具，面向 Claude/Cursor/Windsurf |
| [dongwoosuk/rhino-grasshopper-mcp](https://github.com/dongwoosuk/rhino-grasshopper-mcp) | 19 | - | 带 ML 自动布局 |
| [tanishqbhattad/rhino-mcp](https://github.com/tanishqbhattad/rhino-mcp) | 38 | - | 128 工具，建筑向（体量/拱/绘图/材质/PDF 描图），宣称 Protocol 5.1 |
| [hov172/rhino_mcp](https://github.com/hov172/rhino_mcp) | 3 | - | 358 工具，含 V-Ray/Enscape/BIM |
| [shaoen901109/agent-bridges](https://github.com/shaoen901109/agent-bridges) | 10 | - | Blender + Rhino/GH + SketchUp + PAD 统一桥 |
| [Ziad-Amr1/rhino-ai-mcp](https://github.com/Ziad-Amr1/rhino-ai-mcp) | - | - | Rhino 8/9 双向实时桥 |

选型建议：**官方优先**（McNeel 维护、Rhino 9 预装、跟着 Rhino 升级走、有 Discourse 支持）。
社区版的价值在：① Rhino 8 老版本、② 想改造协议本身（Python 好改）、③ 需要现成的领域工具集（建筑/珠宝）。

## 3. 三条替代架构（不属于 MCP，但常被一起问）

1. **rhino3dm（纯库）**：`mcneel/rhino3dm`（779★）读写 .3dm，不需要开 Rhino。适合批处理/生成后离线落地文件，但不执行 Rhino 命令、不开 GH。
2. **Rhino.Compute / compute.rhino3d**：`mcneel/compute.rhino3d`（409★）+ appserver，把 GH 定义丢给无头 Rhino 算。适合服务器侧批量、Web 后端、渲染农场。
3. **Rhino.Inside**：把 Rhino 嵌进 Revit/AutoCAD/CPython 等宿主（`mcneel/rhino.inside` 422★）。适合"Rhino 是别人的一个环节"。

关系：MCP 管**交互式/会话式**操作；Compute 管**无头批量**；rhino3dm 管**文件级**。

## 4. 接到 DSH 的具体方案（待执行）

本机 `dsh-win-dispatch` 已示范了 DSH 插件直接当 MCP 客户端的写法（`lib/index.js` 里
streamable-HTTP + session id 握手）。Rhino 官方 router 是 **stdio**，两条路：

**A. 包一层 DSH 插件（推荐，可控）**
新建 `dsh-rhino` 插件：内部 `child_process.spawn` 起 `rhino-mcp-router --default-version 9`，
走 JSON-RPC over stdio，暴露 `rhino_*` 工具（建模/查询/截图/跑 C#）。
好处：能在工具层强制 `begin_undo_group`/`end_undo_group`（一个 Agent 回合 = 一步撤销）、
能加只读模式、能把截图直接回灌给视觉审片流程。

**B. 直连 10500（轻量）**
Rhino 跑 `MCPStart` 后 localhost:10500 直接说话；DSH 侧写薄客户端。
好处：不依赖 router 二进制；代价：要自己实现 slot 发现与错误语义。

前置步骤（两条路都要）：
1. 在 Rhino 9 里执行 `MCPStart`（确认 10500 起监听：`lsof -nP -iTCP:10500`）
2. `MCPConnect` 打印配置，抄下 `--default-version` 与端口
3. 起 router 后确认它能在 `~/Library/Application Support/McNeel/Rhinoceros/ai/listeners` 建目录（本机该路径在沙箱下被拒，需要在非沙箱环境跑）

## 5. 待验证 / 风险

- 未验证：`MCPStart` 在本机 Rhino 9.1 的实际端口与工具全集（本次未在 GUI 里执行命令）。
- 未验证：router 与 DSH 的 stdio 桥在 macOS 沙箱下的表现（上面已看到一次权限拒绝，需脱沙箱）。
- 风险：`run_csharp` / "执行任意 Rhino 命令" 是全权限面，任何接入都要先定只读/撤销策略。
- 风险：GH2 工具只在 WIP/BETA，Rhino 9.1 正式版上的 `g2_*` 可用性待实测。

## 6. 来源

- https://github.com/mcneel/RhinoAI
- https://mcneel.github.io/RhinoAI/docs/getting-started/codex/
- https://mcneel.github.io/RhinoAI/docs/getting-started/cc-plugin/
- https://mcneel.github.io/RhinoAI/docs/getting-started/lm-studio/
- https://mcneel.github.io/RhinoAI/docs/troubleshooting/
- https://www.rhino3d.com/cn/
- https://cn.discourse.mcneel.com/t/topic/2403 （中文论坛：MCPConnect 工作流、Rhino 9 预装说明）
- https://www.syzygia.com.tw/news/rhino_261102-rhino-world-2026-rhino-9-grasshopper-2-mcp.html （Rhino World 2026：MCPConnect/MCPStart/MCPStatus）
- https://github.com/jingcheng-chen/rhinomcp
- 其余社区仓库见第 2 节表格链接
