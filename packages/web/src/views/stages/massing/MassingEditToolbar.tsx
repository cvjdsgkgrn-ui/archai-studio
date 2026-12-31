import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.js';
import {
  IconCamera,
  IconMagnet,
  IconMove,
  IconPlus,
  IconRedo,
  IconSave,
  IconUndo,
  IconVertices,
} from '../../../components/Icons.js';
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
  extraControls?: ReactNode;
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
  extraControls,
}: MassingEditToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="secondary" onClick={onAddBlock}>
          <IconPlus size={12} />
          <span>新建体块</span>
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
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                editMode === mode ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
              }`}
            >
              {mode === 'transform' ? <IconMove size={11} /> : <IconVertices size={11} />}
              <span>{label}</span>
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
          <IconUndo size={12} />
          <span>撤销</span>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={onRedo}
          disabled={!futureCount}
          title="重做（⇧⌘Z / Ctrl+Y）"
        >
          <IconRedo size={12} />
          <span>重做</span>
        </Button>
        <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
        <span className="inline-flex items-center gap-1 text-[11px] text-muted">
          <IconMagnet size={11} />
          <span>吸附</span>
        </span>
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

      <div className="flex flex-wrap items-center gap-1.5">
        {extraControls}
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
          <IconCamera size={12} />
          <span className="hidden sm:inline">{capturing ? '截图中…' : '截图存附件'}</span>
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
              <IconSave size={12} />
              <span>{saving ? '保存中…' : '保存体块'}</span>
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
