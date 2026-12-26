// 体块模型与图纸导出面板：集中处理 .3dm / GLB / GLTF / OBJ / IFC4 / DXF / SVG / 表皮与 Rhino-GH2 桥接命令。
import { useMemo, useState } from 'react';
import { Button } from '../../components/Button.js';
import { Label, Select } from '../../components/Field.js';
import { download, fileUrl } from '../../lib/api.js';
import { buildBridgeCommands, formatBytes } from '../../lib/massing-export.js';
import type { Massing } from '../../lib/types.js';

export function MassingExports({
  massing,
  projectId,
  onExportModel,
}: {
  massing: Massing;
  projectId: number;
  onExportModel?: (format: 'glb' | 'gltf') => Promise<{ bytes: number; filename: string }>;
}) {
  const [facadeStyle, setFacadeStyle] = useState('fin');
  const [exportNote, setExportNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [exporting, setExporting] = useState<'glb' | 'gltf' | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showBridge, setShowBridge] = useState(false);

  const bridgeCmds = useMemo(
    () => buildBridgeCommands(projectId, massing.name || `massing-${massing.id}`),
    [projectId, massing.name, massing.id],
  );

  const runModelExport = async (format: 'glb' | 'gltf') => {
    if (!onExportModel) return;
    setExporting(format);
    setExportNote(null);
    try {
      const res = await onExportModel(format);
      setExportNote({ kind: 'ok', text: `已导出 ${res.filename}（${formatBytes(res.bytes)}）` });
    } catch (err) {
      setExportNote({
        kind: 'err',
        text: err instanceof Error ? err.message : '导出失败，请检查三维视口是否就绪',
      });
    } finally {
      setExporting(null);
    }
  };

  const copyCmd = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      setExportNote({ kind: 'err', text: '剪贴板复制失败，请手动选中命令复制' });
    }
  };

  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/60 p-2.5">
        <div className="text-[11px] font-medium text-ink">三维模型（米 · 含旋转与坡屋顶）</div>
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant="primary"
            onClick={() => download(fileUrl.massing3dm(massing.id), `massing-${massing.id}.3dm`)}
          >
            .3dm（Rhino）
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!onExportModel || exporting !== null}
            onClick={() => void runModelExport('glb')}
          >
            {exporting === 'glb' ? '导出中…' : 'GLB（实时）'}
          </Button>
          <Button
            size="sm"
            disabled={!onExportModel || exporting !== null}
            onClick={() => void runModelExport('gltf')}
          >
            {exporting === 'gltf' ? '导出中…' : 'GLTF（实时）'}
          </Button>
          <Button size="sm" onClick={() => download(fileUrl.massingObj(massing.id), `massing-${massing.id}.obj`)}>
            OBJ（逐层）
          </Button>
          <Button size="sm" onClick={() => download(fileUrl.massingObj(massing.id, 'envelope'), `massing-${massing.id}-envelope.obj`)}>
            OBJ（包络）
          </Button>
          <Button size="sm" onClick={() => download(fileUrl.massingIfc(massing.id), `massing-${massing.id}.ifc`)}>
            IFC4
          </Button>
        </div>
        {exportNote ? (
          <p className={`text-[11px] ${exportNote.kind === 'ok' ? 'text-success' : 'text-danger'}`}>
            {exportNote.text}
          </p>
        ) : null}
      </div>

      <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/40 p-2.5">
        <div className="text-[11px] font-medium text-ink">二维图纸与剖面</div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" onClick={() => download(fileUrl.massingDxf(massing.id), `massing-${massing.id}.dxf`)}>
            DXF 平面（毫米）
          </Button>
          <Button size="sm" onClick={() => download(fileUrl.massingAxo(massing.id), `axo-${massing.id}.svg`)}>
            轴测 SVG
          </Button>
          <Button size="sm" onClick={() => download(fileUrl.massingSection(massing.id, 'ns'), `section-ns-${massing.id}.svg`)}>
            横剖 SVG
          </Button>
          <Button size="sm" onClick={() => download(fileUrl.massingSection(massing.id, 'ew'), `section-ew-${massing.id}.svg`)}>
            纵剖 SVG
          </Button>
        </div>
      </div>

      <div className="flex items-end gap-1.5">
        <div className="w-32">
          <Label>表皮样式</Label>
          <Select
            value={facadeStyle}
            onChange={(e) => setFacadeStyle((e.target as HTMLSelectElement).value)}
            options={[
              { value: 'fin', label: '竖向翼片' },
              { value: 'eave', label: '水平挑檐' },
              { value: 'louver', label: '百叶' },
            ]}
          />
        </div>
        <Button
          size="sm"
          onClick={() => download(fileUrl.massingFacadeObj(massing.id, facadeStyle), `facade-${massing.id}.obj`)}
        >
          导出表皮 OBJ
        </Button>
      </div>

      <div className="grid gap-1.5 rounded-lg border border-line bg-surface-2/50 p-2">
        <button
          type="button"
          onClick={() => setShowBridge((v) => !v)}
          className="flex items-center justify-between text-left text-[11px] font-medium text-ink"
        >
          <span>Rhino / Grasshopper 桥接（.3dm / .gh2）</span>
          <span className="text-faint">{showBridge ? '收起' : '展开'}</span>
        </button>
        {showBridge ? (
          <div className="grid gap-2 pt-1 text-[10.5px]">
            <p className="text-muted">
              通过本地 Python <code className="rounded bg-surface px-1">bridge/</code>（rhino3dm，无需 Rhino 许可）导出带语义 <code className="rounded bg-surface px-1">UserString</code> 的 .3dm 体量或生成 .gh2 定义包。
            </p>
            {(
              [
                ['3dm', '导出 .3dm / DXF / IFC 并回校', bridgeCmds.selfcheck3dm],
                ['gh2', '生成 Grasshopper .gh2 桥接包', bridgeCmds.grasshopperPkg],
                ['mcp', '启动桥接 MCP 服务（stdio）', bridgeCmds.mcpServer],
              ] as const
            ).map(([key, title, cmd]) => (
              <div key={key} className="grid gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-ink">{title}</span>
                  <button
                    type="button"
                    onClick={() => void copyCmd(key, cmd)}
                    className="rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] text-muted transition-colors hover:text-ink"
                  >
                    {copiedKey === key ? '已复制' : '复制'}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded border border-line/70 bg-surface p-1.5 font-mono text-[10px] text-muted">
                  {cmd}
                </pre>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <p className="text-[11px] text-faint">
        GLB/GLTF 与 OBJ 用米（Blender / Rhino / SketchUp / Quick Look），DXF 用毫米（AutoCAD），IFC4 用米（Revit / ArchiCAD）。
      </p>
    </div>
  );
}
