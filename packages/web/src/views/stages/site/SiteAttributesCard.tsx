import { useState } from 'react';
import {
  boundsOfPoints,
  polygonArea,
  polygonPerimeter,
  type SiteLayer,
  type Terrain,
  type XY,
} from '@archai/core';
import { Button } from '../../../components/Button.js';
import { Card, CardHead } from '../../../components/Card.js';
import { Input, Label } from '../../../components/Field.js';
import {
  buildPresetBoundary,
  computeNetSiteArea,
  num,
  type SitePresetShape,
  type SiteSetbacksValue,
} from './site-helpers.js';

export type { SiteSetbacksValue };

export interface SiteAttributesCardProps {
  revision: number;
  name: string;
  northAngle: number;
  setbacks?: SiteSetbacksValue;
  setbacksDirty?: boolean;
  savingSetbacks?: boolean;
  setbackPolygon?: XY[] | null;
  showSetbacks?: boolean;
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
  onToggleShowSetbacks?: (show: boolean) => void;
  onApplyPresetBoundary?: (points: XY[]) => void;
  onSetExtentToBoundary: () => void;
  onResetExtent: () => void;
}

const PRESET_OPTIONS: Array<{ key: SitePresetShape; label: string }> = [
  { key: 'rect', label: '矩形' },
  { key: 'l-shape', label: 'L 形' },
  { key: 'trapezoid', label: '梯形' },
];

export function SiteAttributesCard({
  revision,
  name,
  northAngle,
  setbacks,
  setbacksDirty = false,
  savingSetbacks = false,
  setbackPolygon = null,
  showSetbacks = true,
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
  onToggleShowSetbacks,
  onApplyPresetBoundary,
  onSetExtentToBoundary,
  onResetExtent,
}: SiteAttributesCardProps) {
  const initialBounds = boundsOfPoints(draft);
  const [presetShape, setPresetShape] = useState<SitePresetShape>('rect');
  const [presetWidth, setPresetWidth] = useState(() =>
    String(Math.round((initialBounds?.width ?? 60) * 10) / 10),
  );
  const [presetDepth, setPresetDepth] = useState(() =>
    String(Math.round((initialBounds?.height ?? 40) * 10) / 10),
  );

  const grossArea = polygonArea(draft);
  const netArea = computeNetSiteArea(draft, holes);
  const hasAnySetback = Boolean(
    setbacks &&
      (setbacks.north > 0 || setbacks.south > 0 || setbacks.east > 0 || setbacks.west > 0),
  );
  const buildableArea = setbackPolygon ? polygonArea(setbackPolygon) : 0;
  const buildableRatio =
    grossArea > 0 && buildableArea > 0 ? Math.round((buildableArea / grossArea) * 1000) / 10 : 0;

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
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-ink">规划退线（m）</span>
                {onToggleShowSetbacks ? (
                  <label className="inline-flex cursor-pointer items-center gap-1 text-[10.5px] text-muted">
                    <input
                      type="checkbox"
                      checked={showSetbacks}
                      onChange={(e) => onToggleShowSetbacks(e.target.checked)}
                      className="h-3 w-3 accent-accent"
                    />
                    <span>画布显示</span>
                  </label>
                ) : null}
              </div>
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
            {hasAnySetback ? (
              <div className="mt-0.5 flex items-center justify-between border-t border-line/70 pt-1.5 text-[10.5px]">
                <span className="text-muted">退线后可建</span>
                {setbackPolygon ? (
                  <span className="num font-medium text-accent-strong">
                    {num(buildableArea)} ㎡ ({buildableRatio}%)
                  </span>
                ) : (
                  <span className="font-medium text-warning">退线过深（无可建区）</span>
                )}
              </div>
            ) : null}
          </div>
        ) : null}
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11.5px]">
          <dt className="text-muted">顶点</dt>
          <dd className="num text-right font-medium">{draft.length}</dd>
          <dt className="text-muted">面积（预览）</dt>
          <dd className="num text-right font-medium">{num(grossArea)} ㎡</dd>
          {holes.length > 0 ? (
            <>
              <dt className="text-muted">净用地（扣洞）</dt>
              <dd className="num text-right font-medium">{num(netArea)} ㎡</dd>
            </>
          ) : null}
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
        {onApplyPresetBoundary ? (
          <details className="rounded-[9px] border border-line bg-surface-2 px-2.5 py-2">
            <summary className="cursor-pointer select-none text-[11.5px] font-medium text-muted">
              快速生成地块形状
            </summary>
            <div className="mt-2 grid gap-2">
              <div className="grid grid-cols-3 gap-1">
                {PRESET_OPTIONS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    disabled={saving}
                    onClick={() => setPresetShape(item.key)}
                    className={`rounded-[7px] border px-2 py-1 text-[11px] font-medium transition-colors ${
                      presetShape === item.key
                        ? 'border-accent bg-accent-soft text-accent-strong'
                        : 'border-line bg-surface text-muted hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="grid gap-0.5 text-[10.5px] text-muted">
                  <span>预设面宽（m）</span>
                  <Input
                    type="number"
                    aria-label="预设面宽（m）"
                    min="8"
                    step="1"
                    value={presetWidth}
                    disabled={saving}
                    onChange={(e) => setPresetWidth(e.target.value)}
                  />
                </label>
                <label className="grid gap-0.5 text-[10.5px] text-muted">
                  <span>预设进深（m）</span>
                  <Input
                    type="number"
                    aria-label="预设进深（m）"
                    min="8"
                    step="1"
                    value={presetDepth}
                    disabled={saving}
                    onChange={(e) => setPresetDepth(e.target.value)}
                  />
                </label>
              </div>
              <Button
                size="sm"
                className="h-7"
                disabled={saving}
                onClick={() => {
                  const w = Number(presetWidth);
                  const d = Number(presetDepth);
                  if (!Number.isFinite(w) || !Number.isFinite(d) || w < 8 || d < 8) return;
                  onApplyPresetBoundary(buildPresetBoundary(presetShape, w, d));
                }}
              >
                应用到红线
              </Button>
            </div>
          </details>
        ) : null}
        <details className="rounded-[9px] border border-line bg-surface-2 px-2.5 py-2">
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
