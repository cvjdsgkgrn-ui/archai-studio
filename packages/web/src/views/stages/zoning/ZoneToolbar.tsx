import { Button } from '../../../components/Button.js';

interface ZoneToolbarProps {
  dirty: boolean;
  saving: boolean;
  revision: number;
  canUndo: boolean;
  canRedo: boolean;
  snap: boolean;
  hasSiteBoundary: boolean;
  clipNote: string | null;
  drawMode?: 'select' | 'draw-poly';
  integrated?: boolean;
  onSave: () => void;
  onReset: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSnapChange: (snap: boolean) => void;
  onClipToSite: () => void;
  onToggleDrawPoly?: () => void;
  onAddSpacing?: () => void;
  onAddZone: () => void;
}

export function ZoneToolbar({
  dirty,
  saving,
  revision,
  canUndo,
  canRedo,
  snap,
  hasSiteBoundary,
  clipNote,
  drawMode = 'select',
  integrated = false,
  onSave,
  onReset,
  onUndo,
  onRedo,
  onSnapChange,
  onClipToSite,
  onToggleDrawPoly,
  onAddSpacing,
  onAddZone,
}: ZoneToolbarProps) {
  return (
    <>
      <div
        className={
          integrated
            ? 'flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-surface-2/60 px-3 py-2'
            : 'flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2'
        }
      >
        <Button variant="primary" size="sm" disabled={!dirty || saving} onClick={onSave}>
          {saving ? '保存中…' : '保存分区'}
        </Button>
        <Button size="sm" disabled={!dirty || saving} onClick={onReset}>
          还原
        </Button>
        <span className="text-[11px] text-muted">
          {dirty ? '有未保存的改动' : `已保存 · revision ${revision}`}
        </span>
        <span className="flex-1" />
        <Button size="sm" variant="ghost" disabled={!canUndo} onClick={onUndo}>
          撤销
        </Button>
        <Button size="sm" variant="ghost" disabled={!canRedo} onClick={onRedo}>
          重做
        </Button>
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
          <input
            type="checkbox"
            checked={snap}
            onChange={(e) => onSnapChange(e.target.checked)}
            className="size-3.5 accent-[var(--color-accent)]"
          />
          磁吸 0.5 m
        </label>
        {hasSiteBoundary ? (
          <Button size="sm" onClick={onClipToSite}>
            贴合红线裁剪
          </Button>
        ) : null}
        {onAddSpacing ? (
          <Button size="sm" onClick={onAddSpacing} title="为各分区四周留出 3m 路网/步行廊道间距">
            留出路网间距
          </Button>
        ) : null}
        {onToggleDrawPoly ? (
          <Button
            size="sm"
            variant={drawMode === 'draw-poly' ? 'primary' : undefined}
            onClick={onToggleDrawPoly}
          >
            {drawMode === 'draw-poly' ? '结束绘制（点起点闭合）' : '绘制多边形'}
          </Button>
        ) : null}
        <Button size="sm" onClick={onAddZone}>
          新增一块
        </Button>
      </div>
      {drawMode === 'draw-poly' ? (
        <p
          className={
            integrated
              ? 'shrink-0 border-b border-line bg-accent-soft/45 px-3 py-1.5 text-[11px] text-ink'
              : 'rounded-lg border border-accent/30 bg-accent-soft/45 px-3 py-1.5 text-[11px] text-ink'
          }
        >
          多边形绘制中：点击画布添加顶点，点回起点 / 双击 / Enter 闭合生成分区，Backspace 撤回上一点，Esc 取消。
        </p>
      ) : null}
      {clipNote ? (
        <p
          className={
            integrated
              ? 'shrink-0 border-b border-line bg-surface-2/40 px-3 py-1.5 text-[11px] text-muted'
              : 'rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[11px] text-muted'
          }
        >
          {clipNote}
        </p>
      ) : null}
    </>
  );
}
