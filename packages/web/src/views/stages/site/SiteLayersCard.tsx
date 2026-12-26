import { useRef, useState } from 'react';
import {
  dxfAciToHex,
  isRasterLayer,
  isVectorLayer,
  type SiteLayer,
  type XY,
} from '@archai/core';
import { Button } from '../../../components/Button.js';
import { Card, CardHead } from '../../../components/Card.js';
import { Input, Label } from '../../../components/Field.js';
import { format, pdfPageSummary, vectorLayerSummary, vectorUnitLabel } from './site-helpers.js';

export interface SiteLayersCardProps {
  layers: SiteLayer[];
  activeLayerId: string | null;
  calibrationLayerId: string | null;
  calibrationPoints: XY[];
  knownDistance: string;
  bearing: string;
  layerError: string | null;
  pdfBusy: string | null;
  uploadBusyLabel: string | null;
  uploadDisabled: boolean;
  assetErrors: Map<string, Error>;
  assetLoading: Set<string>;
  onSelectLayer: (layerId: string) => void;
  onImportFile: (file: File) => void;
  onUpdateLayer: (id: string, patch: Partial<SiteLayer>) => void;
  onRemoveLayer: (id: string) => void;
  onToggleVectorLayer: (layer: SiteLayer, name: string, visible: boolean) => void;
  onSetVectorScale: (layer: SiteLayer, raw: string) => void;
  onChangePdfPage: (layer: SiteLayer, page: number) => void;
  onStartCalibration: (layer: SiteLayer) => void;
  onCancelCalibration: () => void;
  onApplyCalibration: () => void;
  onClearCalibrationPoints: () => void;
  onKnownDistanceChange: (value: string) => void;
  onBearingChange: (value: string) => void;
}

export function SiteLayersCard({
  layers,
  activeLayerId,
  calibrationLayerId,
  calibrationPoints,
  knownDistance,
  bearing,
  layerError,
  pdfBusy,
  uploadBusyLabel,
  uploadDisabled,
  assetErrors,
  assetLoading,
  onSelectLayer,
  onImportFile,
  onUpdateLayer,
  onRemoveLayer,
  onToggleVectorLayer,
  onSetVectorScale,
  onChangePdfPage,
  onStartCalibration,
  onCancelCalibration,
  onApplyCalibration,
  onClearCalibrationPoints,
  onKnownDistanceChange,
  onBearingChange,
}: SiteLayersCardProps) {
  const [renamingLayer, setRenamingLayer] = useState<string | null>(null);
  const [renamingName, setRenamingName] = useState('');
  const renameCancelled = useRef(false);

  const startRenameLayer = (layer: SiteLayer) => {
    renameCancelled.current = false;
    setRenamingLayer(layer.id);
    setRenamingName(layer.name ?? '');
  };

  /** 提交行内改名：回车或失焦触发；Esc 走 renameCancelled 直接退出，不落库。 */
  const commitRenameLayer = (layer: SiteLayer) => {
    if (renameCancelled.current) {
      renameCancelled.current = false;
      setRenamingLayer(null);
      return;
    }
    const nextName = renamingName.trim();
    setRenamingLayer(null);
    if (!nextName || nextName === (layer.name ?? '')) return;
    onUpdateLayer(layer.id, { name: nextName });
  };

  return (
    <Card className="overflow-hidden">
      <CardHead title="底图与配准" note={`${layers.length} 图层`} />
      <div className="grid gap-2.5 p-3.5">
        <label
          className={`flex cursor-pointer items-center justify-center rounded-[9px] border border-dashed border-line-strong bg-surface-2 px-2.5 py-2 text-[11.5px] font-medium text-muted transition-colors hover:bg-surface ${
            uploadDisabled ? 'pointer-events-none opacity-55' : ''
          }`}
        >
          {uploadBusyLabel ?? '导入底图 PNG / JPG / WebP / DXF / SVG / PDF'}
          <input
            type="file"
            aria-label="导入底图文件"
            accept="image/png,image/jpeg,image/webp,.dxf,application/dxf,application/octet-stream,.svg,image/svg+xml,.pdf,application/pdf"
            className="sr-only"
            disabled={uploadDisabled}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) onImportFile(file);
            }}
          />
        </label>
        <p className="text-[10.5px] leading-relaxed text-faint">
          PNG/JPG/WebP 可两点配准；PDF 会按目标页在本地渲染成图片，切页后旧配准清空；DXF/SVG
          按矢量图层提取路径与几何，不展开 INSERT 图块，也不把乱线自动当成墙或等高线。
        </p>

        {layers.length === 0 ? (
          <p className="rounded-[8px] bg-surface-2 px-2 py-3 text-[11px] leading-relaxed text-muted">
            还没有底图。先导入一张总平面或地形图；栅格图解锁后做两点配准，DXF / SVG 直接按矢量图层显示。
          </p>
        ) : (
          layers
            .slice()
            .sort((a, b) => a.zIndex - b.zIndex)
            .map((layer) => {
              const active = layer.id === activeLayerId;
              const calibrating = layer.id === calibrationLayerId;
              return (
                <div
                  key={layer.id}
                  className={`rounded-[9px] border p-2 ${
                    active ? 'border-accent bg-accent-soft/30' : 'border-line bg-surface-2/60'
                  }`}
                >
                  <div className="flex w-full items-start justify-between gap-2">
                    {renamingLayer === layer.id ? (
                      <input
                        autoFocus
                        className="min-w-0 flex-1 rounded-[6px] border border-line bg-surface px-1.5 py-1 text-[11.5px] font-semibold text-ink outline-none focus:border-accent"
                        value={renamingName}
                        onChange={(event) => setRenamingName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            commitRenameLayer(layer);
                          } else if (event.key === 'Escape') {
                            event.preventDefault();
                            renameCancelled.current = true;
                            setRenamingLayer(null);
                          }
                        }}
                        onBlur={() => commitRenameLayer(layer)}
                      />
                    ) : (
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-start justify-between gap-2 text-left"
                        onClick={() => onSelectLayer(layer.id)}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[11.5px] font-semibold text-ink">
                            {layer.name || '未命名底图'}
                          </span>
                          <span className="mt-0.5 block text-[10px] text-faint">
                            {isVectorLayer(layer)
                              ? vectorLayerSummary(layer)
                              : layer.kind === 'pdf'
                                ? pdfPageSummary(layer)
                                : `${layer.kind} · ${layer.width}×${layer.height}px · ${
                                    layer.calibration ? '已配准' : '未配准'
                                  }`}
                          </span>
                          {isVectorLayer(layer) && layer.assetId ? (
                            <span className="mt-0.5 block text-[10px] text-faint">
                              {!layer.visible
                                ? '隐藏时不加载几何'
                                : assetErrors.get(layer.id)
                                  ? `资产读取失败：${assetErrors.get(layer.id)!.message}`
                                  : assetLoading.has(layer.id)
                                    ? '加载几何…'
                                    : '几何已加载'}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    )}
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-[10px] text-muted">
                        {layer.visible ? '显示' : '隐藏'}
                      </span>
                      {renamingLayer === layer.id ? null : (
                        <button
                          type="button"
                          className="rounded-[5px] border border-line px-1.5 py-0.5 text-[10px] text-muted hover:border-accent hover:text-ink"
                          onClick={() => startRenameLayer(layer)}
                        >
                          改名
                        </button>
                      )}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] text-muted">
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={layer.visible}
                        onChange={(event) =>
                          onUpdateLayer(layer.id, { visible: event.target.checked })
                        }
                      />
                      显示
                    </label>
                    {layer.kind === 'raster' || layer.kind === 'pdf' ? (
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={!layer.locked}
                          onChange={(event) =>
                            onUpdateLayer(layer.id, { locked: !event.target.checked })
                          }
                        />
                        解锁
                      </label>
                    ) : null}
                    <span className="flex-1" />
                    <Button
                      size="sm"
                      variant="danger"
                      className="h-7"
                      onClick={() => onRemoveLayer(layer.id)}
                    >
                      删除
                    </Button>
                  </div>

                  {active ? (
                    <div className="mt-2 grid gap-2 border-t border-line pt-2">
                      <label className="grid grid-cols-[48px_1fr_32px] items-center gap-1 text-[10.5px] text-muted">
                        <span>不透明度</span>
                        <input
                          type="range"
                          min="0.1"
                          max="1"
                          step="0.05"
                          value={layer.opacity}
                          className="accent-accent"
                          onChange={(event) =>
                            onUpdateLayer(layer.id, { opacity: Number(event.target.value) })
                          }
                        />
                        <span className="num text-right">{Math.round(layer.opacity * 100)}%</span>
                      </label>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label htmlFor={`tx-${layer.id}`}>原点 X（m）</Label>
                          <Input
                            id={`tx-${layer.id}`}
                            type="number"
                            step="0.1"
                            value={format(layer.transform.tx)}
                            onChange={(event) => {
                              const value = Number(event.target.value);
                              if (!Number.isFinite(value)) return;
                              onUpdateLayer(layer.id, {
                                transform: { ...layer.transform, tx: value },
                              });
                            }}
                          />
                        </div>
                        <div>
                          <Label htmlFor={`ty-${layer.id}`}>原点 Y（m）</Label>
                          <Input
                            id={`ty-${layer.id}`}
                            type="number"
                            step="0.1"
                            value={format(layer.transform.ty)}
                            onChange={(event) => {
                              const value = Number(event.target.value);
                              if (!Number.isFinite(value)) return;
                              onUpdateLayer(layer.id, {
                                transform: { ...layer.transform, ty: value },
                              });
                            }}
                          />
                        </div>
                      </div>

                      {layer.kind === 'pdf' ? (
                        <div className="grid gap-1.5 rounded-[8px] border border-line bg-surface p-2">
                          <div className="flex items-center gap-1.5 text-[10.5px] text-muted">
                            <span className="shrink-0">页</span>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 px-1.5"
                              disabled={layer.page <= 1 || Boolean(pdfBusy)}
                              onClick={() => onChangePdfPage(layer, layer.page - 1)}
                            >
                              上一页
                            </Button>
                            <Input
                              key={`${layer.id}-${layer.page}`}
                              type="number"
                              min="1"
                              max={layer.pageCount}
                              defaultValue={layer.page}
                              disabled={Boolean(pdfBusy)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') event.currentTarget.blur();
                              }}
                              onBlur={(event) => {
                                const next = Number(event.target.value);
                                if (Number.isInteger(next) && next !== layer.page) {
                                  onChangePdfPage(layer, next);
                                }
                              }}
                            />
                            <span className="num shrink-0">/ {layer.pageCount}</span>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 px-1.5"
                              disabled={layer.page >= layer.pageCount || Boolean(pdfBusy)}
                              onClick={() => onChangePdfPage(layer, layer.page + 1)}
                            >
                              下一页
                            </Button>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              className="h-7"
                              disabled={Boolean(pdfBusy)}
                              onClick={() => onChangePdfPage(layer, layer.page)}
                            >
                              重渲染当前页
                            </Button>
                            <span className="text-[10px] leading-relaxed text-faint">
                              {pdfBusy
                                ? pdfBusy
                                : `页面旋转 ${layer.pageRotation}° · 切页会清空配准`}
                            </span>
                          </div>
                        </div>
                      ) : null}

                      {isVectorLayer(layer) ? (
                        <div className="grid gap-1.5">
                          <div>
                            <Label htmlFor={`scale-${layer.id}`}>1 图形单位 = 多少米</Label>
                            <Input
                              id={`scale-${layer.id}`}
                              type="number"
                              min="0.000001"
                              step="0.001"
                              value={format(layer.transform.scale, 8)}
                              onChange={(event) => onSetVectorScale(layer, event.target.value)}
                            />
                          </div>
                          <p className="text-[10px] leading-relaxed text-faint">
                            源单位 {vectorUnitLabel(layer.vectorSource?.units ?? 'unitless')} ·
                            旋转 {format(layer.transform.rotation)}°
                          </p>
                        </div>
                      ) : (
                        <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10.5px]">
                          <dt className="text-muted">比例</dt>
                          <dd className="num text-right">{format(layer.transform.scale)} m/px</dd>
                          <dt className="text-muted">旋转</dt>
                          <dd className="num text-right">{format(layer.transform.rotation)}°</dd>
                        </dl>
                      )}

                      {isVectorLayer(layer) ? (
                        <div className="grid gap-1.5 rounded-[8px] border border-line bg-surface p-2">
                          <div className="flex items-center justify-between text-[10.5px] text-muted">
                            <span>{layer.kind === 'svg' ? 'SVG 图层' : 'CAD 图层'}</span>
                            <span className="num">
                              {layer.vectorLayers.filter((item) => item.visible).length}/
                              {layer.vectorLayers.length}
                            </span>
                          </div>
                          <div className="grid max-h-28 gap-1 overflow-auto pr-1">
                            {layer.vectorLayers.length ? (
                              layer.vectorLayers.map((item) => (
                                <label
                                  key={item.name}
                                  className="flex items-center gap-1.5 text-[10.5px] text-muted"
                                >
                                  <input
                                    type="checkbox"
                                    checked={item.visible}
                                    onChange={(event) =>
                                      onToggleVectorLayer(layer, item.name, event.target.checked)
                                    }
                                  />
                                  <span
                                    className="inline-block size-2 shrink-0 rounded-full"
                                    style={{ backgroundColor: dxfAciToHex(item.color) }}
                                  />
                                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                                  <span className="num shrink-0 text-faint">
                                    {item.entityCount}
                                  </span>
                                </label>
                              ))
                            ) : (
                              <p className="text-[10px] text-faint">
                                没有 LAYER 表，实体都在 0 层。
                              </p>
                            )}
                          </div>
                          {layer.vectorSource ? (
                            <>
                              <p className="text-[10px] leading-relaxed text-faint">
                                {layer.vectorSource.counts
                                  .slice(0, 5)
                                  .map((item) => `${item.type} ${item.count}`)
                                  .join(' · ')}
                              </p>
                              {layer.vectorSource.warnings.slice(0, 3).map((warning) => (
                                <p
                                  key={warning}
                                  className="text-[10px] leading-relaxed text-warning"
                                >
                                  {warning}
                                </p>
                              ))}
                            </>
                          ) : null}
                        </div>
                      ) : null}

                      {layer.kind === 'raster' || layer.kind === 'pdf' ? (
                        calibrating ? (
                          <div className="grid gap-2 rounded-[8px] border border-warning/30 bg-warning-soft/40 p-2">
                            <p className="text-[10.5px] leading-relaxed text-muted">
                              在底图上点两个已知点。第一点作为锚点不动；方位角留空只改比例，填了则同时旋转。
                            </p>
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span>已选 {calibrationPoints.length} / 2</span>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 px-1.5"
                                onClick={onClearCalibrationPoints}
                              >
                                重新选点
                              </Button>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <Label htmlFor={`distance-${layer.id}`}>已知距离（m）</Label>
                                <Input
                                  id={`distance-${layer.id}`}
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  value={knownDistance}
                                  onChange={(event) => onKnownDistanceChange(event.target.value)}
                                />
                              </div>
                              <div>
                                <Label htmlFor={`bearing-${layer.id}`}>方位角（°）</Label>
                                <Input
                                  id={`bearing-${layer.id}`}
                                  type="number"
                                  step="1"
                                  placeholder="留空只改比例"
                                  value={bearing}
                                  onChange={(event) => onBearingChange(event.target.value)}
                                />
                              </div>
                            </div>
                            <div className="flex gap-1.5">
                              <Button
                                size="sm"
                                onClick={onApplyCalibration}
                                disabled={calibrationPoints.length !== 2}
                              >
                                应用配准
                              </Button>
                              <Button size="sm" variant="ghost" onClick={onCancelCalibration}>
                                取消
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              size="sm"
                              onClick={() => onStartCalibration(layer)}
                              disabled={layer.locked || !isRasterLayer(layer)}
                            >
                              两点配准
                            </Button>
                            {layer.locked ? (
                              <span className="text-[10px] text-faint">先勾选“解锁”</span>
                            ) : null}
                            {layer.calibration ? (
                              <span className="text-[10px] text-faint">
                                基线 {format(layer.calibration.distance)} m
                              </span>
                            ) : null}
                          </div>
                        )
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })
        )}
        {layerError ? (
          <p className="rounded-[8px] bg-danger-soft px-2 py-1.5 text-[10.5px] leading-relaxed text-danger">
            {layerError}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
