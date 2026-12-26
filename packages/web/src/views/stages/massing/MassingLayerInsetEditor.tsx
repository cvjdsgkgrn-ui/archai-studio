import { Button } from '../../../components/Button.js';

export type Inset = { n: number; s: number; e: number; w: number };

interface MassingLayerInsetEditorProps {
  blockLabel: string;
  layerInsets: Inset[];
  saving: boolean;
  onPatchLayer: (layerIndex: number, side: keyof Inset, value: number) => void;
  onApply: () => void;
  onCancel: () => void;
}

export function MassingLayerInsetEditor({
  blockLabel,
  layerInsets,
  saving,
  onPatchLayer,
  onApply,
  onCancel,
}: MassingLayerInsetEditorProps) {
  return (
    <div className="grid gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2">
      <div className="text-[11px] font-semibold text-ink">
        逐层退台 — {blockLabel}（{layerInsets.length} 层）
      </div>
      <div className="grid gap-1">
        {layerInsets.map((row, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <span className="num w-14 text-[11px] text-muted">第 {i + 1} 层</span>
            {(['n', 's', 'e', 'w'] as const).map((k) => (
              <label key={k} className="flex items-center gap-1 text-[11px] uppercase text-muted">
                <span>{k}</span>
                <input
                  aria-label={`${blockLabel} 第 ${i + 1} 层 ${k.toUpperCase()} 退台`}
                  type="number"
                  step={0.1}
                  min={0}
                  max={12}
                  value={row[k]}
                  onChange={(e) => onPatchLayer(i, k, Number(e.target.value))}
                  className="num w-14 rounded border border-line bg-surface px-1 py-0.5 text-ink"
                />
              </label>
            ))}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={onApply} disabled={saving}>
          应用逐层退台
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
          取消
        </Button>
      </div>
    </div>
  );
}
