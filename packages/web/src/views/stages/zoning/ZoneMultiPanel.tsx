import { useState } from 'react';
import { Button } from '../../../components/Button.js';
import { Input, Label } from '../../../components/Field.js';
import { clamp } from '../../../lib/zone-geometry.js';

export type AlignMode = 'left' | 'cx' | 'right' | 'top' | 'cy' | 'bottom';

const ALIGN_LABEL: Record<AlignMode, string> = {
  left: '左对齐',
  cx: '水平居中',
  right: '右对齐',
  top: '顶对齐',
  cy: '垂直居中',
  bottom: '底对齐',
};

interface ZoneMultiPanelProps {
  count: number;
  area: number;
  onAlign: (mode: AlignMode) => void;
  onDistribute: (axis: 'horizontal' | 'vertical') => void;
  onArray: (rows: number, cols: number, gapX: number, gapY: number) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function ZoneMultiPanel({
  count,
  area,
  onAlign,
  onDistribute,
  onArray,
  onDelete,
  onClose,
}: ZoneMultiPanelProps) {
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(2);
  const [gapX, setGapX] = useState(1);
  const [gapY, setGapY] = useState(1);

  return (
    <div className="grid flex-1 content-start gap-3 overflow-auto p-3.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] font-medium text-accent hover:underline"
        >
          ← 取消选择
        </button>
        <span className="num text-[10px] text-faint">{count} 块</span>
      </div>

      <div>
        <div className="mb-1.5 flex items-baseline justify-between">
          <span className="text-[11px] font-medium text-ink">已选 {count} 块</span>
          <span className="num text-[11px] text-muted">合计 {area} ㎡</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(['left', 'cx', 'right', 'top', 'cy', 'bottom'] as AlignMode[]).map((mode) => (
            <Button key={mode} size="sm" onClick={() => onAlign(mode)}>
              {ALIGN_LABEL[mode]}
            </Button>
          ))}
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <Button
            size="sm"
            disabled={count < 3}
            title={count < 3 ? '至少选择 3 块分区' : '锁定左右最外侧，均匀分布中间分区'}
            onClick={() => onDistribute('horizontal')}
          >
            水平等距
          </Button>
          <Button
            size="sm"
            disabled={count < 3}
            title={count < 3 ? '至少选择 3 块分区' : '锁定上下最外侧，均匀分布中间分区'}
            onClick={() => onDistribute('vertical')}
          >
            垂直等距
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-line bg-surface-2/50 p-2.5">
        <p className="mb-2 text-[11px] font-medium text-ink">复制阵列</p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor="array-rows" hint="1–6">
              行
            </Label>
            <Input
              id="array-rows"
              type="number"
              min={1}
              max={6}
              className="num"
              value={rows}
              onChange={(e) => setRows(clamp(Number(e.target.value) || 1, 1, 6))}
            />
          </div>
          <div>
            <Label htmlFor="array-cols" hint="1–6">
              列
            </Label>
            <Input
              id="array-cols"
              type="number"
              min={1}
              max={6}
              className="num"
              value={cols}
              onChange={(e) => setCols(clamp(Number(e.target.value) || 1, 1, 6))}
            />
          </div>
          <div>
            <Label htmlFor="array-gap-x" hint="米">
              列间距
            </Label>
            <Input
              id="array-gap-x"
              type="number"
              min={0}
              max={20}
              step={0.5}
              className="num"
              value={gapX}
              onChange={(e) => setGapX(clamp(Number(e.target.value) || 0, 0, 20))}
            />
          </div>
          <div>
            <Label htmlFor="array-gap-y" hint="米">
              行间距
            </Label>
            <Input
              id="array-gap-y"
              type="number"
              min={0}
              max={20}
              step={0.5}
              className="num"
              value={gapY}
              onChange={(e) => setGapY(clamp(Number(e.target.value) || 0, 0, 20))}
            />
          </div>
        </div>
        <Button className="mt-2 w-full" size="sm" onClick={() => onArray(rows, cols, gapX, gapY)}>
          按 {rows} × {cols} 生成
        </Button>
        <p className="mt-1.5 text-[10px] leading-relaxed text-faint">
          以所选范围为单位重复，越出红线的副本会被跳过。
        </p>
      </div>

      <Button variant="danger" size="sm" onClick={onDelete}>
        删除这 {count} 块
      </Button>
    </div>
  );
}
