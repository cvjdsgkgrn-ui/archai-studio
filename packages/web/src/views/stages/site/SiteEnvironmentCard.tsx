import type { SiteEnvironment, Terrain } from '@archai/core';
import { Button } from '../../../components/Button.js';
import { Card, CardHead } from '../../../components/Card.js';
import { Input } from '../../../components/Field.js';
import { IconCompass } from '../../../components/Icons.js';
import {
  computeSiteSolarSummary,
  computeTerrainDrainage,
  formatCompassDirection,
} from './site-analysis.js';

export interface SiteEnvironmentCardProps {
  latitude: number;
  northAngle: number;
  terrain: Terrain | null;
  environment: SiteEnvironment;
  environmentDirty: boolean;
  savingEnvironment: boolean;
  showEnvOverlay: boolean;
  onToggleShowEnvOverlay: (show: boolean) => void;
  onChangeEnvironment: (patch: Partial<SiteEnvironment>) => void;
  onSaveEnvironment: () => void;
}

const NOISE_OPTIONS: Array<{ value: NonNullable<SiteEnvironment['noiseSide']>; label: string }> = [
  { value: 'none', label: '无明显噪声面' },
  { value: 'south', label: '南侧临主干道' },
  { value: 'north', label: '北侧临主干道' },
  { value: 'east', label: '东侧临主干道' },
  { value: 'west', label: '西侧临主干道' },
];

export function SiteEnvironmentCard({
  latitude,
  northAngle,
  terrain,
  environment,
  environmentDirty,
  savingEnvironment,
  showEnvOverlay,
  onToggleShowEnvOverlay,
  onChangeEnvironment,
  onSaveEnvironment,
}: SiteEnvironmentCardProps) {
  const solar = computeSiteSolarSummary(latitude, northAngle);
  const drainage = computeTerrainDrainage(terrain);
  const summerWind = environment.summerWindDeg ?? 135;
  const winterWind = environment.winterWindDeg ?? 315;

  return (
    <Card className="overflow-hidden">
      <CardHead title="自然环境分析" note={`纬度 ${solar.latitude}°`} />
      <div className="grid gap-2.5 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
            <input
              type="checkbox"
              checked={showEnvOverlay}
              onChange={(e) => onToggleShowEnvOverlay(e.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            <IconCompass size={12} className="text-accent" />
            <span>画布叠加日照与风向分析</span>
          </label>
          <Button
            size="sm"
            variant={environmentDirty ? 'primary' : 'ghost'}
            className="h-6 px-2 text-[10.5px]"
            disabled={!environmentDirty || savingEnvironment}
            onClick={onSaveEnvironment}
          >
            {savingEnvironment ? '保存中…' : '保存环境'}
          </Button>
        </div>

        <dl className="grid grid-cols-2 gap-x-2 gap-y-1 rounded-[8px] bg-surface-2 px-2.5 py-2 text-[11px]">
          <dt className="text-muted">夏至 / 春秋 / 冬至正午</dt>
          <dd className="num text-right font-medium">
            {solar.summerNoonAltDeg}° / {solar.equinoxNoonAltDeg}° / {solar.winterNoonAltDeg}°
          </dd>
          <dt className="text-muted">冬至日照间距参考</dt>
          <dd className="num text-right font-medium text-accent-strong">
            1 : {solar.winterShadowRatio} H
          </dd>
          <dt className="text-muted">主采光优势面</dt>
          <dd className="text-right font-medium">{solar.mainDaylightSide}</dd>
          <dt className="text-muted">地形排水坡向</dt>
          <dd className="text-right font-medium">
            {drainage
              ? `${drainage.directionLabel}（${drainage.slopePercent}%）`
              : '平地或未录高程'}
          </dd>
        </dl>

        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-0.5 text-[10.5px] text-muted">
            <span>
              夏季主导风向（{formatCompassDirection(summerWind)}风）
            </span>
            <Input
              type="number"
              aria-label="夏季主导风向"
              min="0"
              max="360"
              step="15"
              value={summerWind}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) {
                  onChangeEnvironment({ summerWindDeg: ((v % 360) + 360) % 360 });
                }
              }}
            />
          </label>
          <label className="grid gap-0.5 text-[10.5px] text-muted">
            <span>
              冬季主导风向（{formatCompassDirection(winterWind)}风）
            </span>
            <Input
              type="number"
              aria-label="冬季主导风向"
              min="0"
              max="360"
              step="15"
              value={winterWind}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) {
                  onChangeEnvironment({ winterWindDeg: ((v % 360) + 360) % 360 });
                }
              }}
            />
          </label>
        </div>

        <label className="grid gap-0.5 text-[10.5px] text-muted">
          <span>主要城市噪声 / 交通干扰面</span>
          <select
            aria-label="主要城市噪声面"
            value={environment.noiseSide ?? 'none'}
            onChange={(e) =>
              onChangeEnvironment({
                noiseSide: e.target.value as SiteEnvironment['noiseSide'],
              })
            }
            className="h-8 rounded-[8px] border border-line bg-surface px-2 text-[11.5px] text-ink outline-none focus:border-accent"
          >
            {NOISE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <textarea
          rows={2}
          aria-label="自然环境补充说明"
          placeholder="记录周边微气候、河道水景、噪音源或冬夏通风策略…"
          value={environment.notes ?? ''}
          onChange={(e) => onChangeEnvironment({ notes: e.target.value })}
          className="w-full resize-none rounded-[8px] border border-line bg-surface-2/60 px-2.5 py-1.5 text-[11px] text-ink outline-none focus:border-accent"
        />
      </div>
    </Card>
  );
}
