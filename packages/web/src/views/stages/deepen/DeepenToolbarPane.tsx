import { useState } from 'react';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { Callout } from '../../../components/Callout.js';
import { download, fileUrl } from '../../../lib/api.js';
import { ROOF_TYPES } from '../../../lib/massing-form.js';
import type { Massing, Site } from '../../../lib/types.js';
import { MEASURED_INPUT } from './deepen-types.js';

export interface DeepenToolbarPaneProps {
  projectId: number;
  gridX: string;
  gridY: string;
  gridValid: boolean;
  gridQuery: string;
  site?: Site | null;
  latestMassing: Massing | null;
  onGridXChange: (value: string) => void;
  onGridYChange: (value: string) => void;
  onJumpToMassing?: () => void;
}

export function DeepenToolbarPane({
  projectId,
  gridX,
  gridY,
  gridValid,
  gridQuery,
  site,
  latestMassing,
  onGridXChange,
  onGridYChange,
  onJumpToMassing,
}: DeepenToolbarPaneProps) {
  const [copyMdState, setCopyMdState] = useState<'idle' | 'ok' | 'err'>('idle');
  const [pkgState, setPkgState] = useState<'idle' | 'loading' | 'ok' | 'err'>('idle');
  const [missing, setMissing] = useState<string[]>([]);

  const roofBlocks = latestMassing
    ? latestMassing.blocks.filter((b) => b.roof && b.roof.type !== 'flat')
    : [];
  const rotatedBlocks = latestMassing
    ? latestMassing.blocks.filter((b) => Math.abs(Number(b.rotDeg) || 0) >= 0.01)
    : [];
  const maxRidgeH = latestMassing
    ? Math.round(
        Math.max(
          0,
          ...latestMassing.blocks.map(
            (b) =>
              (Number(b.baseElev) || 0) +
              (Number(b.mH) || 0) +
              (b.roof && b.roof.type !== 'flat' ? Number(b.roof.height) || 0 : 0),
          ),
        ) * 100,
      ) / 100
    : 0;

  return (
    <Pane
      role="toolbar"
      eyebrow="01 · 参数与成果导出"
      title="深化"
      note="把分区与体块落成逐层可施工的构件尺寸"
      actions={
        <>
          <a
            href={`/api/v1/projects/${projectId}/deepen/markdown${gridQuery}`}
            download
            className="inline-flex h-8 shrink-0 items-center justify-center rounded-[8px] border border-accent bg-accent px-3 text-[11.5px] font-semibold text-surface shadow-card transition-colors duration-150 hover:border-accent-strong hover:bg-accent-strong"
          >
            下载作业单
          </a>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                const res = await fetch(`/api/v1/projects/${projectId}/deepen/markdown${gridQuery}`);
                if (!res.ok) throw new Error('fetch failed');
                const md = await res.text();
                await navigator.clipboard.writeText(md);
                setCopyMdState('ok');
                window.setTimeout(() => setCopyMdState('idle'), 2000);
              } catch {
                setCopyMdState('err');
                window.setTimeout(() => setCopyMdState('idle'), 2500);
              }
            }}
          >
            {copyMdState === 'ok' ? '已复制作业单' : copyMdState === 'err' ? '复制失败' : '复制作业单'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={pkgState === 'loading'}
            onClick={async () => {
              setPkgState('loading');
              try {
                const res = await fetch(`/api/v1/projects/${projectId}/package${gridQuery}`);
                if (!res.ok) throw new Error('package failed');
                const header = res.headers.get('X-Package-Missing') ?? '';
                let decoded = header;
                try {
                  decoded = decodeURIComponent(header);
                } catch {
                  /* 头里 % 不成对时按原文走，宁可显示怪名字也别丢掉提示 */
                }
                const missingFiles = decoded
                  .split(' / ')
                  .map((name) => name.trim())
                  .filter((name) => name !== '');
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                download(url, `project-${projectId}-package.zip`);
                URL.revokeObjectURL(url);
                setMissing(missingFiles);
                setPkgState('ok');
                window.setTimeout(() => setPkgState('idle'), 2200);
              } catch {
                setPkgState('err');
                window.setTimeout(() => setPkgState('idle'), 2500);
              }
            }}
          >
            {pkgState === 'loading'
              ? '打包中…'
              : pkgState === 'ok'
                ? '已导出成果包'
                : pkgState === 'err'
                  ? '导出失败'
                  : '导出成果包（zip）'}
          </Button>
        </>
      }
      bodyClassName="grid gap-2.5 p-4 text-[12px] leading-relaxed text-muted"
    >
      <p>
        深化这一步读上游的分区与体块，产出深化指令：标高、公差、每层楼板与构件尺寸。指令按
        archai-deepen/1 契约逐条写进作业单，方便带到 CAD / Rhino 里照着建；柱网只影响导出与回校清单的构件数，不改上一步的体块几何。
      </p>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-line pt-2.5">
        <label className="flex items-center gap-1 text-[11px] text-muted">
          X
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            aria-label="柱网 X 跨度"
            value={gridX}
            onChange={(event) => onGridXChange(event.target.value)}
            className={`${MEASURED_INPUT} h-8 w-20 tabular-nums`}
          />
          米
        </label>
        <span className="text-[11px] text-faint">×</span>
        <label className="flex items-center gap-1 text-[11px] text-muted">
          Y
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            aria-label="柱网 Y 跨度"
            value={gridY}
            onChange={(event) => onGridYChange(event.target.value)}
            className={`${MEASURED_INPUT} h-8 w-20 tabular-nums`}
          />
          米
        </label>
        <span className="text-[11px] text-faint">柱网跨度（米），默认 8×8 · Markdown（.md）</span>
        {site ? (
          <span className="ml-auto text-[11px] text-muted">
            第 1 阶段 场地：{site.area} ㎡ · {site.boundary.length} 个顶点
          </span>
        ) : null}
      </div>
      {latestMassing ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
            <span className="font-medium text-ink">上游体块：{latestMassing.name}</span>
            <span>{latestMassing.blocks.length} 块</span>
            <span>旋转 {rotatedBlocks.length} 块</span>
            <span>
              坡屋顶 {roofBlocks.length} 块
              {roofBlocks.length > 0
                ? `（${Array.from(new Set(roofBlocks.map((b) => ROOF_TYPES[b.roof!.type]))).join('/')}）`
                : ''}
            </span>
            <span className="num">屋脊最高 {maxRidgeH} m</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onJumpToMassing ? (
              <Button size="sm" variant="secondary" onClick={onJumpToMassing}>
                回体块调整 →
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => download(fileUrl.massing3dm(latestMassing.id), `massing-${latestMassing.id}.3dm`)}
            >
              导出 .3dm（Rhino）
            </Button>
          </div>
        </div>
      ) : null}
      {gridValid ? null : (
        <div className="text-[11px] text-faint">
          X、Y 都要填正数；不合法时这次请求按默认 8×8 走。
        </div>
      )}
      {missing.length > 0 ? <Callout tone="warn">成果包缺件：{missing.join('、')}</Callout> : null}
    </Pane>
  );
}
