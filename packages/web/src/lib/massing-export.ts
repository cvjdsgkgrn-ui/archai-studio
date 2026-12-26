// 阶段 4 导出工具：浏览器端 GLB/GLTF 2.0（动态加载 GLTFExporter，不增加首屏体积）
// 以及 Rhino / Grasshopper bridge（.3dm / .gh2）命令行与 MCP 指令生成。
import type * as THREE from 'three';

export interface BridgeCommands {
  selfcheck3dm: string;
  grasshopperPkg: string;
  mcpServer: string;
}

/** 生成与 bridge/README.md 一致的本地 CLI 命令。 */
export function buildBridgeCommands(projectId: number, stem?: string): BridgeCommands {
  const safeId = Math.max(1, Math.trunc(Number(projectId) || 1));
  const safeStem = (stem || `project-${safeId}`).replace(/[^a-zA-Z0-9_-]/g, '-');
  return {
    selfcheck3dm: `PYTHONPATH=bridge .venv/bin/python -m bridge.selfcheck ${safeId}`,
    grasshopperPkg: `PYTHONPATH=bridge .venv/bin/python -c "from archai_bridge import source, deepen, grasshopper; doc = deepen.project(source.load_project(${safeId})); print(grasshopper.write_package(doc, 'outbox/grasshopper', '${safeStem}'))"`,
    mcpServer: `PYTHONPATH=bridge .venv/bin/python -m archai_bridge.mcp_server`,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 将 Three.js 对象（仅体块/屋顶/表皮组，不含相机灯光与辅助线）导出为 GLB 或 GLTF 2.0。 */
export async function exportObjectAsGltf(
  object: THREE.Object3D,
  filename: string,
  binary: boolean,
): Promise<{ bytes: number; filename: string }> {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  const exporter = new GLTFExporter();

  const result = await new Promise<ArrayBuffer | Record<string, unknown>>((resolve, reject) => {
    exporter.parse(
      object,
      (res) => resolve(res as ArrayBuffer | Record<string, unknown>),
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
      { binary, onlyVisible: true },
    );
  });

  if (binary && result instanceof ArrayBuffer) {
    const blob = new Blob([result], { type: 'model/gltf-binary' });
    triggerBlobDownload(blob, filename);
    return { bytes: result.byteLength, filename };
  }

  const json = JSON.stringify(result, null, 2);
  const blob = new Blob([json], { type: 'model/gltf+json' });
  triggerBlobDownload(blob, filename);
  return { bytes: blob.size, filename };
}
