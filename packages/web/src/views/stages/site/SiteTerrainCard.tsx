import type { SiteLayer, summarizeTerrain, Terrain } from '@archai/core';
import { Button } from '../../../components/Button.js';
import { Card, CardHead } from '../../../components/Card.js';
import { Input, Label } from '../../../components/Field.js';
import { num } from './site-helpers.js';

export interface SiteTerrainCardProps {
  terrain: Terrain | null;
  terrainStats: ReturnType<typeof summarizeTerrain>;
  showTerrain: boolean;
  spotPickMode: boolean;
  spotElevation: string;
  terrainNote: string | null;
  loadedDxfLayers: SiteLayer[];
  onToggleShowTerrain: (value: boolean) => void;
  onClearTerrain: () => void;
  onSpotElevationChange: (value: string) => void;
  onToggleSpotPickMode: () => void;
  onImportCsv: (file: File) => void;
  onExtractDxfLayer: (layer: SiteLayer) => void;
  onRemoveSpotLevel: (index: number) => void;
}

export function SiteTerrainCard({
  terrain,
  terrainStats,
  showTerrain,
  spotPickMode,
  spotElevation,
  terrainNote,
  loadedDxfLayers,
  onToggleShowTerrain,
  onClearTerrain,
  onSpotElevationChange,
  onToggleSpotPickMode,
  onImportCsv,
  onExtractDxfLayer,
  onRemoveSpotLevel,
}: SiteTerrainCardProps) {
  return (
    <Card className="overflow-hidden">
      <CardHead
        title="地形与高程"
        note={`${terrainStats.spotCount} 点 · ${terrainStats.contourCount} 线`}
      />
      <div className="grid gap-2.5 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted">
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={showTerrain}
              onChange={(event) => onToggleShowTerrain(event.target.checked)}
            />
            画布显示等高线与高程点
          </label>
          {terrain && (terrain.spotLevels.length > 0 || terrain.contours.length > 0) ? (
            <button
              type="button"
              className="text-[10.5px] text-danger hover:underline"
              onClick={onClearTerrain}
            >
              清空
            </button>
          ) : null}
        </div>

        {terrainStats.minElevation !== null && terrainStats.maxElevation !== null ? (
          <dl className="grid grid-cols-2 gap-x-2 gap-y-1 rounded-[8px] bg-surface-2 px-2.5 py-2 text-[11px]">
            <dt className="text-muted">标高范围</dt>
            <dd className="num text-right font-medium">
              {num(terrainStats.minElevation)} ~ {num(terrainStats.maxElevation)} m
            </dd>
            <dt className="text-muted">最大高差 ΔZ</dt>
            <dd className="num text-right font-medium">{num(terrainStats.relief)} m</dd>
            <dt className="text-muted">估算平均坡度</dt>
            <dd className="num text-right font-medium">
              {terrainStats.avgSlopePercent !== null ? `${terrainStats.avgSlopePercent}%` : '—'}
            </dd>
          </dl>
        ) : (
          <p className="rounded-[8px] bg-surface-2 px-2 py-2.5 text-[11px] leading-relaxed text-muted">
            还没有高程数据。可在画布直接点选高程点、导入 x,y,z 格式 CSV，或从带 Z 值的 DXF 地形图一键提取。
          </p>
        )}

        {terrainStats.warnings.map((warning) => (
          <p
            key={warning}
            className="rounded-[8px] border border-warning/30 bg-warning-soft/40 px-2 py-1.5 text-[10.5px] leading-relaxed text-warning"
          >
            {warning}
          </p>
        ))}

        <div className="grid grid-cols-[92px_1fr] items-end gap-1.5">
          <div>
            <Label htmlFor="spot-z">标高 Z（m）</Label>
            <Input
              id="spot-z"
              type="number"
              step="0.1"
              value={spotElevation}
              onChange={(event) => onSpotElevationChange(event.target.value)}
            />
          </div>
          <Button
            size="sm"
            variant={spotPickMode ? 'primary' : undefined}
            onClick={onToggleSpotPickMode}
          >
            {spotPickMode ? '停止画布采点' : '画布点选高程点'}
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <label className="flex cursor-pointer items-center justify-center rounded-[8px] border border-dashed border-line-strong bg-surface-2 px-2.5 py-1.5 text-[11px] font-medium text-muted transition-colors hover:bg-surface">
            导入高程点 CSV
            <input
              type="file"
              aria-label="导入高程点 CSV"
              accept=".csv,.txt,text/csv,text/plain"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) onImportCsv(file);
              }}
            />
          </label>
          {loadedDxfLayers.map((layer) => (
            <Button
              key={`extract-${layer.id}`}
              size="sm"
              onClick={() => onExtractDxfLayer(layer)}
            >
              提取 DXF 高程
            </Button>
          ))}
        </div>

        {terrain && terrain.spotLevels.length > 0 ? (
          <details className="rounded-[8px] border border-line bg-surface-2 px-2.5 py-1.5">
            <summary className="cursor-pointer select-none text-[11px] font-medium text-muted">
              高程点列表（{terrain.spotLevels.length}）
            </summary>
            <ul className="mt-1.5 grid max-h-32 gap-1 overflow-auto pr-1 text-[10.5px] text-muted">
              {terrain.spotLevels.slice(0, 30).map((spot, idx) => (
                <li key={idx} className="flex items-center justify-between gap-2">
                  <span className="num truncate">
                    ({num(spot.x)}, {num(spot.y)}) · Z {spot.z >= 0 ? `+${num(spot.z)}` : num(spot.z)} m
                  </span>
                  <button
                    type="button"
                    className="shrink-0 text-[10px] text-danger hover:underline"
                    onClick={() => onRemoveSpotLevel(idx)}
                  >
                    删
                  </button>
                </li>
              ))}
              {terrain.spotLevels.length > 30 ? (
                <li className="text-[10px] text-faint">
                  仅展示前 30 条，共 {terrain.spotLevels.length} 个高程点。
                </li>
              ) : null}
            </ul>
          </details>
        ) : null}

        {terrainNote ? (
          <p className="rounded-[8px] bg-surface-2 px-2 py-1.5 text-[10.5px] leading-relaxed text-muted">
            {terrainNote}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
