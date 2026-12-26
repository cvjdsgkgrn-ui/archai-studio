import {
  polygonArea,
  polygonPerimeter,
  type SiteLayer,
  type Terrain,
  type XY,
} from '@archai/core';
import { Button } from '../../../components/Button.js';
import { Card, CardHead } from '../../../components/Card.js';
import { Input, Label } from '../../../components/Field.js';
import { num } from './site-helpers.js';

export interface SiteSetbacksValue {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface SiteAttributesCardProps {
  revision: number;
  name: string;
  northAngle: number;
  setbacks?: SiteSetbacksValue;
  setbacksDirty?: boolean;
  savingSetbacks?: boolean;
  draft: XY[];
  holes: XY[][];
  layers: SiteLayer[];
  terrain: Terrain | null;
  hasExplicitExtent: boolean;
  extentArea: number;
  saving: boolean;
  onNameChange: (value: string) => void;
  onNorthAngleChange: (value: number) => void;
  onSetbackChange?: (side: keyof SiteSetbacksValue, value: number) => void;
  onSaveSetbacks?: () => void;
  onSetExtentToBoundary: () => void;
  onResetExtent: () => void;
}

export function SiteAttributesCard({
  revision,
  name,
  northAngle,
  setbacks,
  setbacksDirty = false,
  savingSetbacks = false,
  draft,
  holes,
  layers,
  terrain,
  hasExplicitExtent,
  extentArea,
  saving,
  onNameChange,
  onNorthAngleChange,
  onSetbackChange,
  onSaveSetbacks,
  onSetExtentToBoundary,
  onResetExtent,
}: SiteAttributesCardProps) {
  return (
    <Card className="overflow-hidden">
      <CardHead title="场地属性" note={`修订 ${revision}`} />
      <div className="grid gap-3 p-3.5">
        <div>
          <Label htmlFor="site-name">名称</Label>
          <Input
            id="site-name"
            value={name}
            placeholder="例如：南侧临街不规则地块"
            disabled={saving}
            onChange={(event) => onNameChange(event.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="site-north" hint="0° 北向上，顺时针为正">
            北向角（°）
          </Label>
          <Input
            id="site-north"
            type="number"
            aria-label="北向角（度）"
            min="0"
            max="360"
            step="1"
            value={northAngle}
            disabled={saving}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (!Number.isFinite(value)) return;
              onNorthAngleChange(((value % 360) + 360) % 360);
            }}
          />
        </div>
        {setbacks && onSetbackChange ? (
          <div className="grid gap-1.5 rounded-[9px] border border-line bg-surface-2/60 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-ink">规划退线（m）</span>
              {onSaveSetbacks ? (
                <Button
                  size="sm"
                  variant={setbacksDirty ? 'primary' : 'ghost'}
                  className="h-6 px-2 text-[10.5px]"
                  disabled={!setbacksDirty || savingSetbacks}
                  onClick={onSaveSetbacks}
                >
                  {savingSetbacks ? '保存中…' : '保存退线'}
                </Button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {([
                ['north', '北侧退线'],
                ['south', '南侧退线'],
                ['east', '东侧退线'],
                ['west', '西侧退线'],
              ] as const).map(([side, label]) => (
                <label key={side} className="grid gap-0.5 text-[10.5px] text-muted">
                  <span>{label}</span>
                  <Input
                    type="number"
                    aria-label={label}
                    min="0"
                    step="0.5"
                    value={setbacks[side]}
                    disabled={saving || savingSetbacks}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (!Number.isFinite(value) || value < 0) return;
                      onSetbackChange(side, value);
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
        ) : null}
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11.5px]">
          <dt className="text-muted">顶点</dt>
          <dd className="num text-right font-medium">{draft.length}</dd>
          <dt className="text-muted">面积（预览）</dt>
          <dd className="num text-right font-medium">{num(polygonArea(draft))} ㎡</dd>
          <dt className="text-muted">周长（预览）</dt>
          <dd className="num text-right font-medium">{num(polygonPerimeter(draft))} m</dd>
          <dt className="text-muted">内洞</dt>
          <dd className="num text-right font-medium">{holes.length}</dd>
          {holes.length > 0 ? (
            <div className="col-span-2 mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-muted">
              {holes.map((ring, i) => {
                const xs = ring.map((p) => p.x);
                const ys = ring.map((p) => p.y);
                const w = Math.max(...xs) - Math.min(...xs);
                const h = Math.max(...ys) - Math.min(...ys);
                return (
                  <span key={i} className="num">
                    洞{i + 1} · {ring.length} 点 · {num(w)}×{num(h)} m
                  </span>
                );
              })}
            </div>
          ) : null}
          <dt className="text-muted">底图图层</dt>
          <dd className="num text-right font-medium">
            {layers.filter((layer) => layer.visible).length}
          </dd>
          <dt className="text-muted">地形要素</dt>
          <dd className="num text-right font-medium">
            {terrain ? terrain.spotLevels.length + terrain.contours.length : 0}
          </dd>
          <dt className="text-muted">出图范围</dt>
          <dd className="num text-right font-medium">
            {hasExplicitExtent ? `${num(extentArea)} ㎡` : `自动 ${num(extentArea)} ㎡`}
          </dd>
        </dl>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" className="h-7" disabled={saving} onClick={onSetExtentToBoundary}>
            以当前边界为图框
          </Button>
          {hasExplicitExtent ? (
            <Button size="sm" variant="ghost" className="h-7" disabled={saving} onClick={onResetExtent}>
              恢复自动外扩
            </Button>
          ) : null}
        </div>
        <details className="mt-2 rounded-[9px] border border-line bg-surface-2 px-2.5 py-2">
          <summary className="cursor-pointer select-none text-[11.5px] font-medium text-muted">
            顶点坐标（{draft.length}）
          </summary>
          <ol className="mt-1.5 grid gap-y-0.5 pl-4 text-[11px] text-muted">
            {draft.map((point, index) => {
              const next = draft[(index + 1) % draft.length]!;
              const edge = Math.hypot(next.x - point.x, next.y - point.y);
              return (
                <li key={index} className="num list-decimal">
                  P{index + 1} ({num(point.x)}, {num(point.y)}) · 边长 {num(edge)} m
                </li>
              );
            })}
          </ol>
        </details>
      </div>
    </Card>
  );
}
