import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/Button.js';
import { Callout } from '../../../components/Callout.js';
import { download, fileUrl } from '../../../lib/api.js';
import { ROOF_TYPES } from '../../../lib/massing-form.js';
import type { Massing, Site } from '../../../lib/types.js';
import { IconChevronDown, IconExport } from './floor-plan-tool-icons.js';

export type DeepenStageTab = 'modeling' | 'backcheck';

export interface DeepenToolbarPaneProps {
  projectId: number;
  gridX: string;
  gridY: string;
  gridValid: boolean;
  gridQuery: string;
  site?: Site | null;
  latestMassing: Massing | null;
  stageTab: DeepenStageTab;
  onStageTabChange: (tab: DeepenStageTab) => void;
  criteriaCount?: number;
  failCount?: number;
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
  stageTab,
  onStageTabChange,
  criteriaCount = 0,
  failCount = 0,
  onGridXChange,
  onGridYChange,
  onJumpToMassing,
}: DeepenToolbarPaneProps) {
  const [copyMdState, setCopyMdState] = useState<'idle' | 'ok' | 'err'>('idle');
  const [pkgState, setPkgState] = useState<'idle' | 'loading' | 'ok' | 'err'>('idle');
  const [missing, setMissing] = useState<string[]>([]);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const deliveryRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!deliveryOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (deliveryRef.current && !deliveryRef.current.contains(e.target as Node)) {
        setDeliveryOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDeliveryOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [deliveryOpen]);

  const roofBlocks = latestMassing
    ? latestMassing.blocks.filter((b) => b.roof && b.roof.type !== 'flat')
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
    <div className="grid gap-2">
      <section
        data-pane-role="toolbar"
        className="flex flex-wrap items-center justify-between gap-2.5 overflow-visible rounded-xl border border-line bg-surface px-3.5 py-2"
      >
        {/* 左：标题 + 工作模式切换（彻底拆开「画图建模」与「工程回校」） */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-[13px] font-semibold tracking-tight text-ink">深化</h2>
            <span className="hidden text-[11px] text-faint sm:inline">2D/3D 建模与回校</span>
          </div>
          <div
            role="tablist"
            aria-label="深化工作模式"
            className="flex items-center rounded-lg border border-line bg-surface-2 p-0.5 text-[11px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={stageTab === 'modeling'}
              onClick={() => onStageTabChange('modeling')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                stageTab === 'modeling'
                  ? 'bg-accent text-surface shadow-card'
                  : 'text-muted hover:text-ink'
              }`}
            >
              平面建模
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={stageTab === 'backcheck'}
              onClick={() => onStageTabChange('backcheck')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                stageTab === 'backcheck'
                  ? 'bg-accent text-surface shadow-card'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <span>指令与回校</span>
              {failCount > 0 ? (
                <span className="num rounded-full bg-danger-soft px-1.5 py-0 text-[9.5px] font-semibold text-danger">
                  超差 {failCount}
                </span>
              ) : criteriaCount > 0 ? (
                <span
                  className={`num rounded-full px-1.5 py-0 text-[9.5px] font-semibold ${
                    stageTab === 'backcheck'
                      ? 'bg-surface/20 text-surface'
                      : 'bg-warning-soft text-warning'
                  }`}
                >
                  {criteriaCount}
                </span>
              ) : null}
            </button>
          </div>
        </div>

        {/* 中：紧凑柱网跨度 + 上游体块摘要 */}
        <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
          <div
            className="flex items-center gap-1 rounded-lg border border-line bg-surface-2/70 px-2 py-1"
            title="柱网跨度（米），影响深化作业单与回校构件数，不直接改上一步体块几何"
          >
            <span className="font-medium text-muted">柱网</span>
            <label className="flex items-center gap-0.5 text-muted">
              <span className="sr-only">X</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                aria-label="柱网 X 跨度"
                value={gridX}
                onChange={(event) => onGridXChange(event.target.value)}
                className="num h-6 w-12 rounded border border-line-strong bg-surface px-1.5 text-center text-[11px] text-ink outline-none focus:border-accent"
              />
            </label>
            <span className="text-faint">×</span>
            <label className="flex items-center gap-0.5 text-muted">
              <span className="sr-only">Y</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                aria-label="柱网 Y 跨度"
                value={gridY}
                onChange={(event) => onGridYChange(event.target.value)}
                className="num h-6 w-12 rounded border border-line-strong bg-surface px-1.5 text-center text-[11px] text-ink outline-none focus:border-accent"
              />
            </label>
            <span className="text-faint">m</span>
          </div>

          {latestMassing ? (
            <div className="hidden items-center gap-2 rounded-lg border border-line bg-surface-2/50 px-2.5 py-1 text-muted xl:flex">
              <span className="font-medium text-ink">{latestMassing.name}</span>
              <span className="num">{latestMassing.blocks.length} 块</span>
              {roofBlocks.length > 0 ? (
                <span>
                  坡顶 {roofBlocks.length}（
                  {Array.from(new Set(roofBlocks.map((b) => ROOF_TYPES[b.roof!.type]))).join('/')}）
                </span>
              ) : null}
              <span className="num">屋脊 {maxRidgeH}m</span>
              {site ? <span className="num text-faint">· 场地 {site.area}㎡</span> : null}
            </div>
          ) : site ? (
            <span className="num hidden text-faint xl:inline">
              场地 {site.area}㎡ · {site.boundary.length} 顶点
            </span>
          ) : null}
        </div>

        {/* 右：回体块 + 收纳后的工程交付菜单 */}
        <div className="flex items-center gap-1.5">
          {latestMassing && onJumpToMassing ? (
            <Button size="sm" variant="ghost" onClick={onJumpToMassing}>
              回体块 →
            </Button>
          ) : null}
          <div ref={deliveryRef} className="relative">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setDeliveryOpen((v) => !v)}
              aria-expanded={deliveryOpen}
              icon={<IconExport size={13} />}
            >
              工程交付
              <IconChevronDown size={12} className="text-muted" />
            </Button>
            {deliveryOpen ? (
              <div
                role="menu"
                className="absolute right-0 top-[calc(100%+6px)] z-30 w-56 rounded-xl border border-line bg-surface p-1.5 shadow-float"
              >
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-faint">
                  深化作业单与成果包
                </div>
                <a
                  role="menuitem"
                  href={`/api/v1/projects/${projectId}/deepen/markdown${gridQuery}`}
                  download
                  onClick={() => setDeliveryOpen(false)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[12px] font-medium text-ink transition-colors hover:bg-surface-2"
                >
                  <span>下载作业单（.md）</span>
                  <span className="text-[10px] text-faint">archai-deepen/1</span>
                </a>
                <button
                  type="button"
                  role="menuitem"
                  onClick={async () => {
                    try {
                      const res = await fetch(
                        `/api/v1/projects/${projectId}/deepen/markdown${gridQuery}`,
                      );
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
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12px] text-ink transition-colors hover:bg-surface-2"
                >
                  <span>
                    {copyMdState === 'ok'
                      ? '已复制作业单'
                      : copyMdState === 'err'
                        ? '复制失败'
                        : '复制作业单'}
                  </span>
                  <span className="text-[10px] text-faint">Markdown</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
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
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12px] text-ink transition-colors hover:bg-surface-2 disabled:opacity-55"
                >
                  <span>
                    {pkgState === 'loading'
                      ? '打包中…'
                      : pkgState === 'ok'
                        ? '已导出成果包'
                        : pkgState === 'err'
                          ? '导出失败'
                          : '导出成果包（zip）'}
                  </span>
                  <span className="text-[10px] text-faint">全套</span>
                </button>
                {latestMassing ? (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        download(
                          fileUrl.massing3dm(latestMassing.id),
                          `massing-${latestMassing.id}.3dm`,
                        );
                        setDeliveryOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12px] text-ink transition-colors hover:bg-surface-2"
                    >
                      <span>导出 .3dm（Rhino）</span>
                      <span className="text-[10px] text-faint">体块</span>
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {gridValid ? null : (
        <div className="px-1 text-[11px] text-warning">
          柱网 X、Y 都要填正数；不合法时请求按默认 8×8 走。
        </div>
      )}
      {missing.length > 0 ? <Callout tone="warn">成果包缺件：{missing.join('、')}</Callout> : null}
    </div>
  );
}
