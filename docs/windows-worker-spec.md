# Windows Worker 边界、通道与转人工规范（Issue #41 / #42）

本文汇总已落地的代码契约与运行约束，对应实现：`packages/core/src/geometry/deepen-escalation.ts`、`packages/api/src/common/worker-client.ts`、`packages/api/src/modules/deepen/deepen.controller.ts`、`bridge/worker/win_worker.py`、`bridge/sketchup/archai_deepen/`。

---

## 一、转人工双阈值与留痕状态图（#41）

```mermaid
stateDiagram-v2
    [*] --> pending: 无体块
    pending --> done: 有体块且未触发回校失败
    done --> needs_human: 任一阈值触发（单构件 >15m / 整轮 >2h / 回校 fail / redrawRatio 超上限）
    needs_human --> needs_human: 连续第 2 轮触发 → autoDeepenPaused = true（熔断，仅输出人工作业单）
    needs_human --> done: 重新提交模型回校且 verdict != fail 且未超时
```

### 计时与时钟口径
- 计时以 **Worker 侧单调时钟（`time.monotonic()` / `Process.clock_gettime(CLOCK_MONOTONIC)`）** 为准，彻底避免 Mac 与 Windows 系统时钟漂移。
- 阈值：`ESCALATION_COMPONENT_LIMIT_MS = 900_000`（15 分钟）、`ESCALATION_ROUND_LIMIT_MS = 7_200_000`（2 小时）。

### 留痕与落库字段（不改 DB `SCHEMA_VERSION = 6`）
- 复用现有 `backcheck_runs` 表，以 `payload.kind` 区分：
  - `'manual'`：人工判据表提交（`POST /deepen/check`）
  - `'model-readback'`：粘贴/导入读回 JSON 回校（`POST /deepen/verify-model`）
  - `'worker-run'`：派发 Windows Worker 后自动回校（`POST /deepen/dispatch`）
- `created_at` 统一写入 ISO 毫秒时间戳（`new Date().toISOString()`），避免与 `massings.created_at` 同秒比较时误判过期。
- 触发转人工时同步写入 `chain_entries`（`kind: 'note'`）：记录触发原因、单调耗时、缺失/多出/超差汇总、连续失败轮次与模型文件路径。
- **恢复规则**：不提供绕过回校的“手动点完成”按钮；仅重新提交模型回校且通过才会恢复 `stages.deepen = 'done'`。

---

## 二、Worker 通道时序图与失败矩阵（#42）

```mermaid
sequenceDiagram
    participant UI as Stage 10 UI
    participant API as Mac NestJS API
    participant WC as worker-client.ts
    participant W as Windows win_worker.py (:8765)
    participant SU as SketchUp 2022 Ruby 2.7

    UI->>API: POST /api/v1/projects/:id/deepen/dispatch { target }
    API->>WC: workerRequest(url, token, "/jobs")
    WC->>WC: 校验私网白名单 + 非空 Bearer + redirect:error
    WC->>W: POST /jobs (archai-deepen/1 几何 JSON)
    W->>W: hmac 校验 Bearer + sha256 幂等缓存 + 单并发锁
    alt target = headless
        W->>W: export.py → DXF/IFC/3dm + ifcopenshell 读回真实包围盒
    else target = sketchup
        W->>SU: 检测 SketchUp.exe，投递 *.job.json 到 C:\ArchAI-Worker\sketchup-jobs\
        SU-->>W: 原子写入 *.result.json（width=X, depth=Y, heightZ=Z）
    end
    W-->>API: { ok, readback[], elapsedMs, maxComponentElapsedMs, modelPath, files }
    API->>API: evaluateModelBackcheck + evaluateEscalation → 落库 backcheck_runs (+ chain_entries)
    API-->>UI: 6 项判据两列报告 + 警告折叠 + 人工作业单
```

### 失败矩阵

| 失败场景 | 处理方式 | 是否重试 / 降级 |
| --- | --- | --- |
| 令牌缺失/错误 | Worker 返回无信息 `403 {"error":"forbidden"}` | 不重试，提示检查 `secrets.json` / `token.txt` |
| 非白名单地址（公网 IP / 域名 / 非 http(s)） | `worker-client.ts` 在发请求前直接拦截 | 不重试，**绝不放宽 `net-guard.ts`** |
| 重定向响应 | `redirect: 'error'` 直接中止 | 不跟随重定向 |
| 重复下发相同 `jobId` + 相同 payload hash | Worker 命中幂等缓存返回原结果并标 `cached: true` | 幂等安全 |
| `target="sketchup"` 但 `SketchUp.exe` 未运行 | Worker 明确返回 `sketchup_not_running` | **不静默降级为 headless** |
| SketchUp 等待超时 | 清理 `.tmp` 与残留 `.job.json`，返回 `sketchup_timeout` | 需人工确认桌面会话与弹窗 |
| 连续 2 轮触发 `needs-human` | `autoDeepenPaused = true` | 熔断停用自动深化，只输出人工作业单 |

---

## 三、Windows 侧启动与安全约定

- **虚拟环境**：`C:\ArchAI-Worker\.venv`（独立于 Mac/Syncthing 同步的 `F:\数据\archai-studio\bridge\.venv`）。
- **产物落点**：`C:\ArchAI-Worker\runs\<jobId>\`（不写入 `F:\数据\`）。
- **令牌位置**：`C:\ArchAI-Worker\token.txt`（或 `ARCHAI_WORKER_TOKEN` 环境变量）；Mac 侧存 `data/secrets.json`（权限 `0600`），接口只返回 `hasToken: boolean`。
- **手动启动命令（Windows）**：

```powershell
$env:ARCHAI_WORKER_TOKEN = (Get-Content C:\ArchAI-Worker\token.txt -Raw).Trim()
C:\ArchAI-Worker\.venv\Scripts\python.exe F:\数据\archai-studio\bridge\worker\win_worker.py
```

- 默认仅按需启动，不未经授权注册常驻开机服务。
