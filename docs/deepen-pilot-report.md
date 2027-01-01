# 深化驱动与回校端到端实测报告（Issue #44）

> 实测日期：2026-12-29。项目：**街角小剧场**（40×25 m 基地，1000 m²，2 体量 + 3 楼板 = 5 构件，GFA 1572.34 m²）。
> 运行链路：Mac 临时 API (`GET /deepen/geometry`) → Windows 工作站 `LAPTOP-T6BI9VDJ` (`C:\ArchAI-Worker\.venv` Python 3.12.10 + `ezdxf 1.4.5` + `ifcopenshell 0.9.0.post1` + `rhino3dm 9.2.0`) → `win_worker.py` (`headless`) → 真实 `.dxf`/`.ifc`/`.3dm` + `ifcopenshell.geom` 读回 → Mac `POST /deepen/verify-model`。

## 一、Windows Worker 行为与耗时实测

| 检验项 | 实测结果 |
| --- | --- |
| 未带令牌访问 `GET /health` | **HTTP 403**（无信息 `{"error":"forbidden"}`） |
| 带令牌访问 `GET /health` | **HTTP 200**（`python: 3.12.10`, `sketchupRunning: false`, `targets: ["headless","sketchup"]`） |
| `headless` 冷启动首轮（含模块加载） | **1,156.0 ms**（单步最长 547.0 ms） |
| `headless` 热态 HTTP 调用 | **15.0 ms**（单步 < 1 ms 级） |
| 重复同 `jobId` + 同内容下发 | `IDEMPOTENT_CACHED=True`（命中幂等缓存，未重复建模） |
| `target="sketchup"`（未启动 `SketchUp.exe`） | `ok: false`, `sketchup_not_running`（未静默降级） |
| 产出文件字节数（`pilot-theater-1`） | `deepen.json` 3,447 B · `dxf` 1,712 B · `ifc` 7,258 B · `3dm` 71,966 B |

## 二、Mac 六项判据回校实测

### 1. 真实读回（未注入误差）→ `PASS` / `stageStatus = done`

| # | 判据 | 实测 / 期望 | 差值 | 判定 |
| --- | --- | --- | --- | --- |
| 1 | 分区面积 | 843.88 m² / 843.88 m² | +0 m²（最大 `p2`） | **PASS** |
| 2 | 层高/体高 | 7200 mm / 7200 mm | +0 mm | **PASS** |
| 3 | 楼面标高 | +0 mm / ±50 mm 绝对 | +0 mm | **PASS** |
| 4 | 构件数与类型分布 | 5（`mass:2 slab:3`）/ 5（`mass:2 slab:3`） | +0 | **PASS** |
| 5 | 覆盖率（地上 mass） | 84.39% / 84.39% | +0% | **PASS** |
| 6 | 需重画比例（逐构件聚合） | 0%（0/5）/ ≤ 30% | 缺失 0 / 多出 0 / 超差 0 | **PASS** |

警告数：`0`。

### 2. 注入误差测试（`p1.slab.1` 标高 +120 mm）→ `FAIL` / `stageStatus = needs-human`

- `FAIL_VERDICT=fail`
- `GET /overview` → `stages.deepen = needs-human`
- `GET /chain` → 自动新增包含「转人工」的 `chain_entries` 记录（`ESCALATION_CHAIN=true`）。

## 三、本轮实测捕获并修复的真实 Bug

- **`rhino3dm 9.2.0` 兼容性 Bug**（`bridge/archai_bridge/export.py`）：`model.Layers.Add(layer)` 在 `9.x` 返回 `None` 而非图层索引，导致 `attrs.LayerIndex = None` 抛 `TypeError`。已改为 `idx if isinstance(idx, int) else (len(model.Layers) - 1)` 并经 Windows 实测通过（成功导出 71,966 B `.3dm`）。
- **Worker 异常处理**（`bridge/worker/win_worker.py`）：为 `_run_job` 补齐 `try/except`，确保异常时返回 JSON 错误而非直接断开 HTTP 连接。

## 四、阈值评估与未验证边界

- **耗时阈值判断**：`headless` 文件生成 + IFC 读回为 **15 ms–1.16 s**，远低于 15 分钟 / 2 小时阈值；**保持现有双阈值不变**，直至完成真实 SketchUp Pro 2022 桌面会话下复杂多体块建模与人工对照计时。
- **未验证项（如实记录）**：
  1. 本轮 Windows 桌面会话未打开 `SketchUp.exe`，插件已安装到 `%APPDATA%\SketchUp\SketchUp 2022\SketchUp\Plugins\` 并通过 Mac `ruby -c` 语法校验，但尚未在 SketchUp 2022 GUI 内完成真实拉起建模与 `readback_model` 实测。
  2. Mac → `http://192.168.31.89:8765` 跨机直连未放行 Windows 防火墙入站规则；本轮 HTTP 校验在 Windows `127.0.0.1:8765` 完成。
  3. 人工对照建模耗时尚未采集，因此暂无「AI vs 人工」加速比数字。

---

## 五、SketchUp Pro 2022 GUI 端到端实测（2027-01-01 补充）

> 实测项目：**街角小剧场 QA**（40×25 m 基地，1000 m²，4 体量 + 5 楼板 = 9 构件，GFA 1234.2 m²，最高 7.2 m）。
> 运行链路：Mac 隔离 API (`GET /deepen/geometry`) → Windows `LAPTOP-T6BI9VDJ` `win_worker.py` (`target="sketchup"`, `127.0.0.1:8765`) → `SketchUp Pro 2022`（`D:\skechuppro\SketchUp.exe`，Ruby 2.7，`archai_deepen/main.rb` 8,094 B 哈希一致）→ 保存 `.skp` + `readback_model` 读回 → Mac `POST /deepen/verify-model`（非过期项目 `p2` 完整验证 `done → needs-human → done`）。

### 1. 本轮实测前加固的 2 处可靠性修复

- **`bridge/sketchup/archai_deepen/main.rb`**（严格保持 Ruby 2.7 兼容，`/usr/bin/ruby -c` 通过）：
  1. `Sketchup.active_model` 判空保护，未打开模型时显式报错；
  2. `run_job_file` 事务开头清理已有顶层 `archai` 属性组/组件，防止同一打开文档重复派发产生 `extraCount`；
  3. `outputDir` 统一反斜杠转正斜杠；
  4. `atomic_write_json` 在 `File.rename` 前删旧目标文件，避免 Windows `EEXIST`/`EACCES`。
- **`bridge/worker/win_worker.py`**（`py_compile` 通过）：`_RESULTS_BY_KEY` 仅缓存 `result.get("ok") is True`，防止瞬时失败（如 `sketchup_not_running` / `sketchup_timeout`）污染同 `jobId` 重试。

### 2. SketchUp Pro 2022 实测耗时与幂等重派

| 作业 | 目标 | `ok` | 读回构件数 | 总耗时 | 单构件最长 | `.skp` 大小 |
| --- | --- | --- | --- | --- | --- | --- |
| `pilot-su-1` | `sketchup` | `true` | **9**（mass:4 slab:5） | **68.8 ms** | **0.5 ms** | **196,968 B** |
| `pilot-su-2`（同窗口重派） | `sketchup` | `true` | **9**（0 重复） | **69.5 ms** | **0.4 ms** | **196,011 B** |

- 桌面实拍目检确认：`pilot-su-2.skp - SketchUp Pro 2022` 视口真实建出 2 层剧场主体 + 低层黑匣子/排练/咖啡体量与楼板，与 Web 3D `MassingStage` 几何一致。
- 证据目录保留于 Windows `C:\ArchAI-Worker\runs\pilot-su-1\` 与 `pilot-su-2\`。

### 3. 真实 SketchUp 读回 → Mac 六项判据回校

| # | 判据 | 实测 / 期望 | 差值 | 判定 |
| --- | --- | --- | --- | --- |
| 1 | 分区面积 | 680 m² / 680 m² | +0 m²（最大 `p4`） | **PASS** |
| 2 | 层高/体高 | 7200 mm / 7200 mm | +0 mm | **PASS** |
| 3 | 楼面标高 | +0 mm / ±50 mm 绝对 | +0 mm | **PASS** |
| 4 | 构件数与类型分布 | 9（`mass:4 slab:5`）/ 9（`mass:4 slab:5`） | +0 | **PASS** |
| 5 | 覆盖率（地上 mass） | 68% / 68% | +0% | **PASS** |
| 6 | 需重画比例（逐构件聚合） | 0%（0/9）/ ≤ 30% | 缺失 0 / 多出 0 / 超差 0 | **PASS** |

警告数：`0`。

### 4. 三态恢复闭环（非过期项目）

- **Round A（真实 SketchUp 读回）**：`verdict: pass` / `stageStatus: done` / `overview.stages.deepen: done`。
- **Round B（对 `p1.slab.0` 注入标高 `+120 mm`）**：`verdict: fail` / `triggered: true` / `stageStatus: needs-human` / `overview.stages.deepen: needs-human`，`chain_entries` 自动追加「深化回校未通过，已转人工」。
- **Round C（重新提交真实读回）**：`verdict: pass` / `stageStatus: done` / `overview.stages.deepen: done`。
- 备注：若项目存在上游过期标记（`stale.deepen`，例如改完场地后尚未重算分区/体块），`overview.stages.deepen` 会按设计继续保持 `needs-human` 直至上游同步完成。

### 5. 跨机 Mac → Windows 局域网 `:8765` 直派全量闭环（2027-01-01 放行防火墙后补测）

用户放行 Windows 防火墙 Python 弹窗后，直接从 Mac 隔离 API 对 `http://192.168.31.89:8765` 完成真实局域网联调：

| 检验项 | 实测结果 |
| --- | --- |
| Mac 直连 `GET http://192.168.31.89:8765/health`（无令牌） | **HTTP 403**（防火墙已放行，令牌鉴权生效） |
| Mac `POST /settings/worker/test`（SketchUp 未启） | **`ok: true`**, `latencyMs: 153`, `python: 3.12.10`, `sketchupRunning: false` |
| Mac `POST /deepen/dispatch` (`headless`, `lan-headless-1`) | **`wallMs: 2,762 ms`**, `verdict: pass`, 6/6 `PASS`（0 mm 偏差 / 0 警告）, `deepen.json` 5,174 B · `dxf` 2,496 B · `ifc` 11,968 B · `3dm` 123,287 B |
| Mac `POST /settings/worker/test`（SketchUp 2022 已启，复用已存密钥） | **`ok: true`**, `latencyMs: 105`, `sketchupRunning: true` |
| Mac `POST /deepen/dispatch` (`sketchup`, `lan-su-1`) | **`wallMs: 1,097 ms`**, `verdict: pass`, **6/6 `PASS`（0 mm / 0 m² / 0%，0 警告）**, `overview.stages.deepen = done`, `check-history` 记录 `worker-run` |
| 真实浏览器 UI 点选「派发 SketchUp」（浅/暗双色目检） | 实时展示 **`在线`** + **`SketchUp 2022 就绪`** + **`总判定: PASS · 阶段状态: done`** 六项两列对照表 |

- **唯一仍待采集指标**：人工对照建模耗时尚未采集，因此暂无「AI vs 人工」加速比数字。
- 证据目录保留于 Windows `C:\ArchAI-Worker\runs\lan-headless-1\` 与 `lan-su-1\`（未动 `C:\ArchAI-Worker\token.txt`）。
