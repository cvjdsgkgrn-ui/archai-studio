"""Windows 建模 Worker（#42）：只按 archai-deepen/1 确定性执行，不调 LLM。

边界与安全约束：
  1. 标准库 HTTP 服务，默认绑定 0.0.0.0:8765（建议搭配防火墙仅放行 Mac / WireGuard 10.10.0.0/24）。
  2. 全部路由强制校验 Authorization: Bearer <token>（读自 ARCHAI_WORKER_TOKEN 或 C:\\ArchAI-Worker\\token.txt）；
     校验失败统一返回无信息 403 {"error":"forbidden"}。
  3. 单并发执行锁 + jobId / sha256 幂等缓存 + 硬超时 + 崩溃 .tmp 文件清理。
  4. 所有运行产物严格落在工作根 C:\\ArchAI-Worker\\runs\\<jobId>\\，绝不写入 F:\\数据\\ 同步盘。
  5. target="sketchup" 时若 SketchUp.exe 未运行，明确报错不静默降级。
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import pathlib
import subprocess
import sys
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
BRIDGE_ROOT = SCRIPT_DIR.parent
if str(BRIDGE_ROOT) not in sys.path:
    sys.path.insert(0, str(BRIDGE_ROOT))

WORK_ROOT = pathlib.Path(os.environ.get("ARCHAI_WORKER_ROOT", "C:/ArchAI-Worker"))
RUNS_DIR = WORK_ROOT / "runs"
SU_JOBS_DIR = WORK_ROOT / "sketchup-jobs"
TOKEN_FILE = WORK_ROOT / "token.txt"
DEFAULT_HOST = os.environ.get("ARCHAI_WORKER_HOST", "0.0.0.0")
DEFAULT_PORT = int(os.environ.get("ARCHAI_WORKER_PORT", "8765"))
JOB_TIMEOUT_S = float(os.environ.get("ARCHAI_WORKER_TIMEOUT_S", "300"))
MAX_BODY_BYTES = 8 * 1024 * 1024

_EXEC_LOCK = threading.Lock()
_CACHE_LOCK = threading.Lock()
_RESULTS_BY_KEY: dict[str, dict] = {}
_JOBS_BY_ID: dict[str, dict] = {}


def _load_token() -> str:
    env_tok = os.environ.get("ARCHAI_WORKER_TOKEN", "").strip()
    if env_tok:
        return env_tok
    if TOKEN_FILE.exists():
        return TOKEN_FILE.read_text(encoding="utf-8").strip()
    return ""


def _safe_job_id(raw: str) -> str:
    cleaned = "".join(ch for ch in str(raw or "") if ch.isalnum() or ch in ("-", "_"))[:64]
    return cleaned or f"job-{int(time.time() * 1000)}"


def _cleanup_tmp_files(folder: pathlib.Path) -> None:
    if not folder.exists():
        return
    for p in folder.glob("*.tmp"):
        try:
            p.unlink()
        except OSError:
            pass


def _sketchup_running() -> bool:
    if sys.platform != "win32":
        return False
    try:
        proc = subprocess.run(
            ["tasklist", "/FI", "IMAGENAME eq SketchUp.exe", "/NH"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        return "SketchUp.exe" in (proc.stdout or "")
    except Exception:
        return False


def _readback_from_ifc(ifc_path: pathlib.Path, deepen: dict) -> list[dict]:
    import ifcopenshell
    import ifcopenshell.geom as g

    mm = 1000.0
    model = ifcopenshell.open(str(ifc_path))
    settings = g.settings()
    settings.set("use-world-coords", True)

    expected = {c["id"]: c for c in deepen.get("components", [])}
    out: list[dict] = []
    for element in model.by_type("IfcElement"):
        shape = g.create_shape(settings, element)
        verts = [float(v) for v in shape.geometry.verts]
        xs, ys, zs = verts[0::3], verts[1::3], verts[2::3]
        cid = None
        for rel in getattr(element, "IsDefinedBy", []) or []:
            definition = getattr(rel, "RelatingPropertyDefinition", None)
            for prop in getattr(definition, "HasProperties", []) or []:
                if prop.Name == "componentId":
                    cid = prop.NominalValue.wrappedValue
        if not cid:
            cid = element.Name or f"#{element.id()}"
        exp = expected.get(cid, {})
        ctype = exp.get("type") or ("slab" if element.is_a("IfcSlab") else "mass")
        w_mm = round((max(xs) - min(xs)) * mm, 1)
        d_mm = round((max(ys) - min(ys)) * mm, 1)
        h_mm = round((max(zs) - min(zs)) * mm, 1)
        elev_mm = round(min(zs) * mm, 1)
        row = {
            "id": str(cid),
            "type": str(ctype),
            "name": str(exp.get("name") or element.Name or cid),
            "levelId": str(exp.get("levelId") or ""),
            "elevation": elev_mm,
            "width": w_mm,
            "depth": d_mm,
            "origin": [round(min(xs) * mm, 1), round(min(ys) * mm, 1), elev_mm],
        }
        if ctype == "slab":
            row["thickness"] = h_mm
        else:
            row["heightZ"] = h_mm
        out.append(row)
    return out


def _execute_headless(job_id: str, deepen: dict) -> dict:
    from archai_bridge import export as export_mod

    started = time.monotonic()
    run_dir = RUNS_DIR / job_id
    run_dir.mkdir(parents=True, exist_ok=True)
    _cleanup_tmp_files(run_dir)

    dxf_path = run_dir / f"{job_id}.dxf"
    ifc_path = run_dir / f"{job_id}.ifc"
    dm_path = run_dir / f"{job_id}.3dm"
    deepen_path = run_dir / f"{job_id}.deepen.json"

    t0 = time.monotonic()
    deepen_path.write_text(json.dumps(deepen, ensure_ascii=False, indent=2), encoding="utf-8")

    files: dict[str, dict] = {
        "deepenJson": {"path": str(deepen_path), "bytes": deepen_path.stat().st_size}
    }
    step_times_ms: list[float] = []

    s_start = time.monotonic()
    dxf_path.write_text(export_mod.to_dxf(deepen), encoding="utf-8")
    step_times_ms.append((time.monotonic() - s_start) * 1000.0)
    files["dxf"] = {"path": str(dxf_path), "bytes": dxf_path.stat().st_size}

    s_start = time.monotonic()
    ifc_path.write_text(export_mod.to_ifc(deepen), encoding="utf-8")
    step_times_ms.append((time.monotonic() - s_start) * 1000.0)
    files["ifc"] = {"path": str(ifc_path), "bytes": ifc_path.stat().st_size}

    s_start = time.monotonic()
    export_mod.to_3dm(deepen, dm_path)
    step_times_ms.append((time.monotonic() - s_start) * 1000.0)
    files["3dm"] = {"path": str(dm_path), "bytes": dm_path.stat().st_size}

    readback = _readback_from_ifc(ifc_path, deepen)
    elapsed_ms = round((time.monotonic() - started) * 1000.0, 1)
    max_comp_ms = round(max(step_times_ms) if step_times_ms else (time.monotonic() - t0) * 1000.0, 1)

    return {
        "ok": True,
        "jobId": job_id,
        "target": "headless",
        "readback": readback,
        "elapsedMs": elapsed_ms,
        "maxComponentElapsedMs": max_comp_ms,
        "modelPath": str(ifc_path),
        "files": files,
    }


def _execute_sketchup(job_id: str, deepen: dict) -> dict:
    if not _sketchup_running():
        return {
            "ok": False,
            "jobId": job_id,
            "target": "sketchup",
            "error": "sketchup_not_running: 请先在 Windows 桌面会话打开 SketchUp Pro 2022 并确认已加载 ArchAI Deepen 扩展",
        }

    SU_JOBS_DIR.mkdir(parents=True, exist_ok=True)
    run_dir = RUNS_DIR / job_id
    run_dir.mkdir(parents=True, exist_ok=True)
    job_path = SU_JOBS_DIR / f"{job_id}.job.json"
    result_path = SU_JOBS_DIR / f"{job_id}.result.json"
    if result_path.exists():
        result_path.unlink()

    tmp_path = SU_JOBS_DIR / f"{job_id}.job.json.tmp"
    tmp_path.write_text(
        json.dumps({"jobId": job_id, "outputDir": str(run_dir), "deepen": deepen}, ensure_ascii=False),
        encoding="utf-8",
    )
    tmp_path.replace(job_path)

    deadline = time.monotonic() + JOB_TIMEOUT_S
    while time.monotonic() < deadline:
        if result_path.exists():
            data = json.loads(result_path.read_text(encoding="utf-8"))
            try:
                result_path.unlink()
            except OSError:
                pass
            return data
        time.sleep(0.5)

    _cleanup_tmp_files(SU_JOBS_DIR)
    if job_path.exists():
        job_path.unlink(missing_ok=True)
    return {
        "ok": False,
        "jobId": job_id,
        "target": "sketchup",
        "error": f"sketchup_timeout: 等待 SketchUp 回传超过 {int(JOB_TIMEOUT_S)}s",
    }


def _run_job(job_id: str, target: str, deepen: dict) -> dict:
    payload_hash = hashlib.sha256(
        json.dumps({"target": target, "deepen": deepen}, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()
    idem_key = f"{job_id}:{payload_hash}"

    with _CACHE_LOCK:
        cached = _RESULTS_BY_KEY.get(idem_key)
        if cached is not None:
            return {**cached, "cached": True}

    with _EXEC_LOCK:
        with _CACHE_LOCK:
            cached = _RESULTS_BY_KEY.get(idem_key)
            if cached is not None:
                return {**cached, "cached": True}
        try:
            if target == "sketchup":
                result = _execute_sketchup(job_id, deepen)
            else:
                result = _execute_headless(job_id, deepen)
        except Exception as exc:
            result = {
                "ok": False,
                "jobId": job_id,
                "target": target,
                "error": f"{type(exc).__name__}: {exc}",
            }
        with _CACHE_LOCK:
            if result.get("ok") is True:
                _RESULTS_BY_KEY[idem_key] = result
            _JOBS_BY_ID[job_id] = result
        return result


class WorkerHandler(BaseHTTPRequestHandler):
    server_version = "ArchAIWorker"
    sys_version = ""

    def log_message(self, format: str, *args) -> None:
        sys.stderr.write(f"[worker] {format % args}\n")

    def _send_json(self, status: int, body: dict) -> None:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _authorized(self) -> bool:
        expected = _load_token()
        if not expected:
            return False
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return False
        presented = auth[7:].strip()
        return hmac.compare_digest(presented, expected)

    def do_GET(self) -> None:  # noqa: N802
        if not self._authorized():
            self._send_json(HTTPStatus.FORBIDDEN, {"error": "forbidden"})
            return
        if self.path == "/health":
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "python": sys.version.split()[0],
                    "workRoot": str(WORK_ROOT),
                    "sketchupRunning": _sketchup_running(),
                    "targets": ["headless", "sketchup"],
                },
            )
            return
        if self.path.startswith("/jobs/"):
            jid = _safe_job_id(self.path.split("/jobs/", 1)[1])
            with _CACHE_LOCK:
                item = _JOBS_BY_ID.get(jid)
            if item is None:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "job_not_found"})
                return
            self._send_json(HTTPStatus.OK, item)
            return
        self._send_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})

    def do_POST(self) -> None:  # noqa: N802
        if not self._authorized():
            self._send_json(HTTPStatus.FORBIDDEN, {"error": "forbidden"})
            return
        if self.path != "/jobs":
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_content_length"})
            return
        if length <= 0 or length > MAX_BODY_BYTES:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_body_size"})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_json"})
            return
        deepen = payload.get("deepen")
        if not isinstance(deepen, dict) or deepen.get("schema") != "archai-deepen/1":
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "expected archai-deepen/1 in deepen"})
            return
        job_id = _safe_job_id(payload.get("jobId", ""))
        target = "sketchup" if payload.get("target") == "sketchup" else "headless"
        result = _run_job(job_id, target, deepen)
        self._send_json(HTTPStatus.OK, result)


def main() -> None:
    RUNS_DIR.mkdir(parents=True, exist_ok=True)
    SU_JOBS_DIR.mkdir(parents=True, exist_ok=True)
    if not _load_token():
        raise SystemExit(
            f"缺少 Worker 令牌：请设置环境变量 ARCHAI_WORKER_TOKEN 或写入 {TOKEN_FILE}"
        )
    httpd = ThreadingHTTPServer((DEFAULT_HOST, DEFAULT_PORT), WorkerHandler)
    print(f"ArchAI Windows Worker listening on http://{DEFAULT_HOST}:{DEFAULT_PORT} (root={WORK_ROOT})", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
