import type { XY } from '@archai/core';
import { Card, CardHead } from '../../../components/Card.js';
import { Input, Label } from '../../../components/Field.js';
import { num } from './site-helpers.js';

export interface SiteVertexCardProps {
  draft: XY[];
  selected: number | null;
  disabled: boolean;
  onBeginEdit: () => void;
  onChangePoint: (index: number, axis: 'x' | 'y', raw: string) => void;
}

export function SiteVertexCard({
  draft,
  selected,
  disabled,
  onBeginEdit,
  onChangePoint,
}: SiteVertexCardProps) {
  const selectedPoint = selected !== null ? draft[selected] : null;
  const prevPoint =
    selected !== null && draft.length > 0 ? draft[(selected - 1 + draft.length) % draft.length] : null;
  const nextPoint =
    selected !== null && draft.length > 0 ? draft[(selected + 1) % draft.length] : null;

  return (
    <Card className="overflow-hidden">
      <CardHead title="选中顶点" note={selected !== null ? `P${selected + 1}` : '未选中'} />
      <div className="p-3.5">
        {selected !== null && selectedPoint && prevPoint && nextPoint ? (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="vertex-x">X（m）</Label>
              <Input
                id="vertex-x"
                type="number"
                step="0.1"
                value={num(selectedPoint.x)}
                disabled={disabled}
                onFocus={onBeginEdit}
                onChange={(event) => onChangePoint(selected, 'x', event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="vertex-y">Y（m）</Label>
              <Input
                id="vertex-y"
                type="number"
                step="0.1"
                value={num(selectedPoint.y)}
                disabled={disabled}
                onFocus={onBeginEdit}
                onChange={(event) => onChangePoint(selected, 'y', event.target.value)}
              />
            </div>
            <div className="col-span-2 flex flex-wrap gap-x-3 text-[11px] text-muted">
              <span className="num">
                ← 边长 {num(Math.hypot(selectedPoint.x - prevPoint.x, selectedPoint.y - prevPoint.y))} m
              </span>
              <span className="num">
                → 边长 {num(Math.hypot(nextPoint.x - selectedPoint.x, nextPoint.y - selectedPoint.y))} m
              </span>
            </div>
          </div>
        ) : (
          <p className="text-[11.5px] leading-relaxed text-muted">
            点一个顶点，就能在这里输入精确坐标。坐标单位是米，Y
            轴向上，原点由项目场地自己定义。
          </p>
        )}
      </div>
    </Card>
  );
}
