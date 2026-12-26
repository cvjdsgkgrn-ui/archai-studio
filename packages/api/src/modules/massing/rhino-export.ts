// 调用本地 bridge/archai_bridge/export.py (rhino3dm) 直接生成 .3dm 二进制体量文件。
// 无 shell 拼接，几何 JSON 通过 stdin 传入，临时 .3dm 文件在 finally 中清理。
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MassingBlock } from '@archai/core';
import { HttpError } from '../../common/http-error.js';

const MM = 1000;

const PY_SCRIPT = `
import json, sys
from archai_bridge.export import to_3dm
data = json.loads(sys.stdin.read())
to_3dm(data, sys.argv[1])
`.trim();

function rotatePt(
  x: number,
  y: number,
  cx: number,
  cy: number,
  rotDeg: number,
): [number, number] {
  if (Math.abs(rotDeg) < 0.01) return [x, y];
  const rad = (rotDeg * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [cx + dx * c + dy * s, cy - dx * s + dy * c];
}

export function buildDeepenPayloadFor3dm(blocks: readonly MassingBlock[]) {
  const components = blocks.map((b, idx) => {
    const ox = Number(b.ox) || 0;
    const oy = Number(b.oy) || 0;
    const oz = Number(b.baseElev) || 0;
    const w = Math.max(0.1, Number(b.mW) || 1);
    const d = Math.max(0.1, Number(b.mD) || 1);
    const h = Math.max(
      0.1,
      Array.isArray(b.heights) && b.heights.length
        ? b.heights.reduce((sum, x) => sum + (Number(x) || 0), 0)
        : Number(b.mH) || (Number(b.layers) || 1) * (Number(b.floorH) || 3.6),
    );
    const rotDeg = Number(b.rotDeg) || 0;
    const cx = ox + w / 2;
    const cy = oy + d / 2;

    const isPolygon = Array.isArray(b.polygon) && b.polygon.length >= 3;
    let polygon: [number, number][] | undefined;
    if (isPolygon && b.polygon) {
      polygon = b.polygon.map((pt) => {
        const [rx, ry] = rotatePt(Number(pt.x) || 0, Number(pt.y) || 0, cx, cy, rotDeg);
        return [Math.round(rx * MM), Math.round(ry * MM)];
      });
    } else if (Math.abs(rotDeg) >= 0.01) {
      const corners: [number, number][] = [
        [ox, oy],
        [ox + w, oy],
        [ox + w, oy + d],
        [ox, oy + d],
      ];
      polygon = corners.map(([x, y]) => {
        const [rx, ry] = rotatePt(x, y, cx, cy, rotDeg);
        return [Math.round(rx * MM), Math.round(ry * MM)];
      });
    }

    const roof =
      b.roof && b.roof.type !== 'flat' && Number(b.roof.height) > 0.05
        ? { type: b.roof.type, height: Math.round(Number(b.roof.height) * MM) }
        : undefined;

    return {
      id: b.id || `B${idx + 1}`,
      type: 'mass',
      origin: [Math.round(ox * MM), Math.round(oy * MM), Math.round(oz * MM)],
      width: Math.round(w * MM),
      depth: Math.round(d * MM),
      heightZ: Math.round(h * MM),
      elevation: Math.round(oz * MM),
      ...(Math.abs(rotDeg) >= 0.01 ? { rotDeg } : {}),
      ...(isPolygon ? { isPolygon: true } : {}),
      ...(polygon ? { polygon } : {}),
      ...(roof ? { roof } : {}),
    };
  });

  return { components };
}

function locateBridgeRoot(): string | null {
  const selfDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'bridge'),
    path.resolve(process.cwd(), '../../bridge'),
    path.resolve(selfDir, '../../../../../bridge'),
    path.resolve(selfDir, '../../../../../../bridge'),
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'archai_bridge', 'export.py'))) return dir;
  }
  return null;
}

export async function exportMassingTo3dm(blocks: readonly MassingBlock[]): Promise<Buffer> {
  const bridgeDir = locateBridgeRoot();
  if (!bridgeDir) {
    throw new HttpError(503, 'Rhino 桥接未就绪：未找到 bridge/archai_bridge/export.py');
  }

  const pythonBin = path.join(bridgeDir, '.venv', 'bin', 'python');
  if (!existsSync(pythonBin)) {
    throw new HttpError(503, 'Rhino 桥接未就绪：未找到 bridge/.venv/bin/python（请先安装 bridge/requirements.txt）');
  }

  const payload = JSON.stringify(buildDeepenPayloadFor3dm(blocks));
  const outPath = path.join(tmpdir(), `archai-massing-${randomUUID()}.3dm`);

  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(pythonBin, ['-c', PY_SCRIPT, outPath], {
        env: { ...process.env, PYTHONPATH: bridgeDir },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
      child.on('error', (err) => reject(err));
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(stderr.trim() || `bridge exit code ${code}`));
      });

      child.stdin.write(payload);
      child.stdin.end();
    });

    return await readFile(outPath);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('No module named') && msg.includes('rhino3dm')) {
      throw new HttpError(503, 'Rhino 桥接未就绪：bridge/.venv 缺少 rhino3dm 依赖');
    }
    throw new HttpError(500, `.3dm 导出失败：${msg}`);
  } finally {
    await rm(outPath, { force: true }).catch(() => undefined);
  }
}
