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
