import type { FacadeStyle } from '@archai/core';
import {
  formatSolarHour,
  SOLAR_TERMS,
  type ClipAxis,
  type RenderStyle,
  type SolarTerm,
} from '../../../lib/massing-env.js';

export interface MassingEnvBarProps {
  renderStyle: RenderStyle;
  sunEnabled: boolean;
  latitude: number;
  solarTerm: SolarTerm;
  solarHour: number;
  clipAxis: ClipAxis;
  clipRatio: number;
  facadeEnabled: boolean;
  facadeStyle: FacadeStyle;
  facadeSpacing: number;
  facadeDepth: number;
  onRenderStyleChange: (style: RenderStyle) => void;
  onToggleSun: () => void;
  onLatitudeChange: (value: number) => void;
  onSolarTermChange: (term: SolarTerm) => void;
  onSolarHourChange: (hour: number) => void;
  onClipAxisChange: (axis: ClipAxis) => void;
  onClipRatioChange: (ratio: number) => void;
  onDisableFacade: () => void;
  onSelectFacadeStyle: (style: FacadeStyle) => void;
  onFacadeSpacingChange: (spacing: number) => void;
  onFacadeDepthChange: (depth: number) => void;
}

export function MassingEnvBar({
  renderStyle,
  sunEnabled,
  latitude,
  solarTerm,
  solarHour,
  clipAxis,
  clipRatio,
  facadeEnabled,
  facadeStyle,
  facadeSpacing,
  facadeDepth,
  onRenderStyleChange,
  onToggleSun,
  onLatitudeChange,
  onSolarTermChange,
  onSolarHourChange,
  onClipAxisChange,
  onClipRatioChange,
  onDisableFacade,
  onSelectFacadeStyle,
  onFacadeSpacingChange,
  onFacadeDepthChange,
}: MassingEnvBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-surface-2/35 px-3 py-2 text-[11px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted">风格</span>
        <div className="flex items-center rounded-md border border-line bg-surface p-0.5">
          {(
            [
              ['solid', '实体白模'],
              ['wireframe', '线框分析'],
              ['sketch', '纸面草图'],
            ] as [RenderStyle, string][]
          ).map(([style, label]) => (
            <button
              key={style}
              type="button"
              onClick={() => onRenderStyleChange(style)}
              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                renderStyle === style ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleSun}
          className={`rounded-md border px-2 py-0.5 font-medium transition-colors ${
            sunEnabled
              ? 'border-accent/40 bg-accent/10 text-accent'
              : 'border-line bg-surface text-muted hover:text-ink'
          }`}
        >
          {sunEnabled ? '日照阴影 · 开' : '日照阴影 · 关'}
        </button>
        {sunEnabled ? (
          <>
            <label className="flex items-center gap-1 text-muted">
              <span>纬度</span>
              <input
                type="number"
                min={-60}
                max={60}
                step={1}
                value={latitude}
                onChange={(e) =>
                  onLatitudeChange(Math.max(-60, Math.min(60, Number(e.target.value) || 0)))
                }
                className="num w-12 rounded border border-line bg-surface px-1 py-0.5 text-ink"
              />
              <span>°</span>
            </label>
            <div className="flex items-center rounded-md border border-line bg-surface p-0.5">
              {(['winter', 'dahan', 'equinox', 'summer'] as SolarTerm[]).map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => onSolarTermChange(term)}
                  className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                    solarTerm === term ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
                  }`}
                >
                  {SOLAR_TERMS[term].label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-muted">
              <input
                type="range"
                min={8}
                max={16}
                step={0.5}
                value={solarHour}
                onChange={(e) => onSolarHourChange(Number(e.target.value))}
                className="w-20 accent-[var(--color-accent)]"
              />
              <span className="num w-10 text-ink">{formatSolarHour(solarHour)}</span>
            </label>
          </>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted">剖切</span>
        <div className="flex items-center rounded-md border border-line bg-surface p-0.5">
          {(
            [
              ['none', '关'],
              ['x', 'X'],
              ['y', 'Y'],
              ['z', 'Z'],
            ] as [ClipAxis, string][]
          ).map(([axis, label]) => (
            <button
              key={axis}
              type="button"
              onClick={() => onClipAxisChange(axis)}
              className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                clipAxis === axis ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {clipAxis !== 'none' ? (
          <label className="flex items-center gap-1.5 text-muted">
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.01}
              value={clipRatio}
              onChange={(e) => onClipRatioChange(Number(e.target.value))}
              className="w-20 accent-[var(--color-accent)]"
            />
            <span className="num w-9 text-ink">{Math.round(clipRatio * 100)}%</span>
          </label>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted">表皮</span>
        <div className="flex items-center rounded-md border border-line bg-surface p-0.5">
          <button
            type="button"
            onClick={onDisableFacade}
            className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
              !facadeEnabled ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
            }`}
          >
            关
          </button>
          {(
            [
              ['fin', '翼片'],
              ['eave', '挑檐'],
              ['louver', '百叶'],
            ] as [FacadeStyle, string][]
          ).map(([style, label]) => (
            <button
              key={style}
              type="button"
              onClick={() => onSelectFacadeStyle(style)}
              className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                facadeEnabled && facadeStyle === style
                  ? 'bg-accent text-surface'
                  : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {facadeEnabled ? (
          <>
            <label className="flex items-center gap-1 text-muted">
              <span>距</span>
              <input
                type="range"
                min={0.8}
                max={4}
                step={0.1}
                value={facadeSpacing}
                onChange={(e) => onFacadeSpacingChange(Number(e.target.value))}
                className="w-14 accent-[var(--color-accent)]"
              />
              <span className="num w-7 text-ink">{facadeSpacing.toFixed(1)}</span>
            </label>
            <label className="flex items-center gap-1 text-muted">
              <span>挑</span>
              <input
                type="range"
                min={0.3}
                max={3}
                step={0.1}
                value={facadeDepth}
                onChange={(e) => onFacadeDepthChange(Number(e.target.value))}
                className="w-14 accent-[var(--color-accent)]"
              />
              <span className="num w-7 text-ink">{facadeDepth.toFixed(1)}</span>
            </label>
          </>
        ) : null}
      </div>
    </div>
  );
}
