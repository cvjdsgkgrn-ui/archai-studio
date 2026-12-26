import { Button } from '../../../components/Button.js';
import type { MassingEditMode } from '../../../components/MassingViewer.js';
import type { SnapStep } from '../../../lib/massing-edit.js';

export interface MassingEditToolbarProps {
  editMode: MassingEditMode;
  snap: SnapStep;
  pastCount: number;
  futureCount: number;
  dirty: boolean;
  saving: boolean;
  capturing: boolean;
  snapNote: string | null;
  onAddBlock: () => void;
  onSwitchEditMode: (mode: MassingEditMode) => void;
  onUndo: () => void;
  onRedo: () => void;
  onSnapChange: (step: SnapStep) => void;
  onCaptureSnapshot: () => void;
  onDiscardDraft: () => void;
  onSaveDraft: () => void;
}

export function MassingEditToolbar({
  editMode,
  snap,
  pastCount,
  futureCount,
  dirty,
  saving,
  capturing,
  snapNote,
  onAddBlock,
  onSwitchEditMode,
  onUndo,
  onRedo,
  onSnapChange,
  onCaptureSnapshot,
  onDiscardDraft,
  onSaveDraft,
}: MassingEditToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-2/70 px-3 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="secondary" onClick={onAddBlock}>
          + 新建体块
        </Button>
        <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
        <div className="flex items-center rounded-md border border-line bg-surface p-0.5">
          {(
            [
              ['transform', '形体变换', '快捷键 T'],
              ['vertex', '顶点塑形', '快捷键 V'],
            ] as [MassingEditMode, string, string][]
          ).map(([mode, label, tip]) => (
            <button
              key={mode}
              type="button"
              title={tip}
              onClick={() => onSwitchEditMode(mode)}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                editMode === mode ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
        <Button
          size="sm"
          variant="ghost"
          onClick={onUndo}
          disabled={!pastCount}
          title="撤销（⌘Z / Ctrl+Z）"
        >
          撤销
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={onRedo}
          disabled={!futureCount}
          title="重做（⇧⌘Z / Ctrl+Y）"
        >
          重做
        </Button>
        <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
        <span className="text-[11px] text-muted">吸附</span>
        {([0, 0.5, 1] as const).map((step) => (
          <button
            key={step}
            type="button"
            onClick={() => onSnapChange(step)}
            className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
              snap === step ? 'bg-accent text-surface' : 'bg-surface text-muted hover:text-ink'
            }`}
          >
            {step === 0 ? '自由' : `${step}m`}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5">
        {snapNote ? (
          <span className={`text-[11px] ${snapNote.includes('失败') ? 'text-danger' : 'text-success'}`}>
            {snapNote}
          </span>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          onClick={onCaptureSnapshot}
          disabled={capturing}
          title="将当前 3D 视口（含日照阴影、剖切与表皮）保存为项目 PNG 附件"
        >
          {capturing ? '截图中…' : '截图存附件'}
        </Button>
        {dirty ? (
          <>
            <span className="num rounded-full bg-warning-soft px-2 py-0.5 text-[10.5px] font-medium text-warning">
              未保存 · {pastCount} 步
            </span>
            <Button size="sm" variant="ghost" onClick={onDiscardDraft} disabled={saving}>
              放弃
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={onSaveDraft}
              disabled={saving}
              title="保存草稿（⌘S / Ctrl+S）"
            >
              {saving ? '保存中…' : '保存体块'}
            </Button>
          </>
        ) : (
          <span className="text-[11px] text-faint">点体块推拉 · T/V 切模式 · 1/2/3 切视角</span>
        )}
      </div>
    </div>
  );
}
