import type {
  SiteContextBuilding,
  SiteFeature,
  SiteFeatureKind,
  SiteLocation,
  XY,
} from '@archai/core';
import { Button } from '../../../components/Button.js';
import { Card, CardHead } from '../../../components/Card.js';
import { Input } from '../../../components/Field.js';
import {
  IconBuildingContext,
  IconMapPin,
  IconSparkles,
  IconTarget,
} from '../../../components/Icons.js';
import { projectPath } from '../../../lib/router.js';
import { num } from './site-helpers.js';

const FEATURE_KIND_META: Record<
  SiteFeatureKind,
  { label: string; badgeClass: string; placeholder: string }
> = {
  viewpoint: {
    label: '景点',
    badgeClass: 'bg-warning-soft text-warning',
    placeholder: '描述景观视线、对景对象或视觉通廊要求',
  },
  focal: {
    label: '焦点',
    badgeClass: 'bg-accent-soft text-accent-strong',
    placeholder: '描述空间节点、主入口或广场聚散功能',
  },
  preserved: {
    label: '保留物',
    badgeClass: 'bg-success-soft text-success',
    placeholder: '说明保留对象（古树/老建筑/水体）及保护范围要求',
  },
  renovatable: {
    label: '可改造',
    badgeClass: 'bg-surface-2 text-ink border border-line',
    placeholder: '说明现状条件及可改造方向（加建/立面更新/置入功能）',
  },
};

const USAGE_LABELS: Record<NonNullable<SiteContextBuilding['usage']>, string> = {
  residential: '住宅',
  commercial: '商业',
  office: '办公',
  public: '公建',
  preserved: '现状保留',
  other: '其他',
};

export interface SiteContextCardProps {
  projectId: number;
  location: SiteLocation | null;
  contextBuildings: SiteContextBuilding[];
  buildingsDirty: boolean;
  savingContext: boolean;
  drawBuildingMode: boolean;
  buildingDraftPoints: XY[];
  selectedBuildingId: string | null;
  features: SiteFeature[];
  featuresDirty: boolean;
  featurePickKind: SiteFeatureKind | null;
  selectedFeatureId: string | null;
  onOpenMapPicker: () => void;
  onToggleDrawBuilding: () => void;
  onFinishBuildingDraft: () => void;
  onCancelBuildingDraft: () => void;
  onSelectBuilding: (id: string | null) => void;
  onUpdateBuilding: (id: string, patch: Partial<SiteContextBuilding>) => void;
  onRemoveBuilding: (id: string) => void;
  onSaveContextBuildings: () => void;
  onToggleFeaturePick: (kind: SiteFeatureKind) => void;
  onAutoDetectFeatures: () => void;
  onSelectFeature: (id: string | null) => void;
  onUpdateFeature: (id: string, patch: Partial<SiteFeature>) => void;
  onRemoveFeature: (id: string) => void;
  onSaveFeatures: () => void;
}

export function SiteContextCard({
  projectId,
  location,
  contextBuildings,
  buildingsDirty,
  savingContext,
  drawBuildingMode,
  buildingDraftPoints,
  selectedBuildingId,
  features,
  featuresDirty,
  featurePickKind,
  selectedFeatureId,
  onOpenMapPicker,
  onToggleDrawBuilding,
  onFinishBuildingDraft,
  onCancelBuildingDraft,
  onSelectBuilding,
  onUpdateBuilding,
  onRemoveBuilding,
  onSaveContextBuildings,
  onToggleFeaturePick,
  onAutoDetectFeatures,
  onSelectFeature,
  onUpdateFeature,
  onRemoveFeature,
  onSaveFeatures,
}: SiteContextCardProps) {
  return (
    <Card className="overflow-hidden">
      <CardHead
        title="区位、周边建筑与场地要素"
        note={`${contextBuildings.length} 栋 · ${features.length} 要素`}
      />
      <div className="grid gap-3 p-3.5">
        {/* 1) 地图选址 */}
        <div className="grid gap-1.5 rounded-[9px] border border-line bg-surface-2/60 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
              <IconMapPin size={12} className="text-accent" />
              <span>区位选址</span>
            </span>
            <Button size="sm" className="h-6 px-2 text-[10.5px]" onClick={onOpenMapPicker}>
              地图选址与截图
            </Button>
          </div>
          {location ? (
            <div className="text-[10.5px] leading-relaxed text-muted">
              <div className="truncate font-medium text-ink">
                {location.address || '已设定项目经纬度'}
              </div>
              <div className="num text-faint">
                {location.lat.toFixed(4)}°N, {location.lng.toFixed(4)}°E
                {location.zoom ? ` · Z${location.zoom}` : ''}
              </div>
            </div>
          ) : (
            <p className="text-[10.5px] leading-relaxed text-faint">
              在地图上点选项目位置，可一键截取卫星/标准底图并自动按真实米制配准，同时同步日照纬度。
            </p>
          )}
        </div>

        {/* 2) 周边建筑描摹（快捷场地模型） */}
        <div className="grid gap-2 rounded-[9px] border border-line bg-surface-2/60 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
              <IconBuildingContext size={12} className="text-accent" />
              <span>周边建筑（场地模型）</span>
            </span>
            <Button
              size="sm"
              variant={buildingsDirty ? 'primary' : 'ghost'}
              className="h-6 px-2 text-[10.5px]"
              disabled={!buildingsDirty || savingContext}
              onClick={onSaveContextBuildings}
            >
              {savingContext ? '保存中…' : '保存周边'}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant={drawBuildingMode ? 'primary' : undefined}
              onClick={onToggleDrawBuilding}
            >
              {drawBuildingMode ? '正在描摹轮廓…' : '描周边建筑'}
            </Button>
            {drawBuildingMode ? (
              <>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={buildingDraftPoints.length < 3}
                  onClick={onFinishBuildingDraft}
                >
                  完成轮廓（{buildingDraftPoints.length} 点）
                </Button>
                <Button size="sm" variant="ghost" onClick={onCancelBuildingDraft}>
                  取消
                </Button>
              </>
            ) : null}
          </div>

          {contextBuildings.length === 0 ? (
            <p className="text-[10.5px] leading-relaxed text-faint">
              点击“描周边建筑”后在画布依次点选多边形顶点，描完自动生成周边体块并同步到第 6 阶段 3D 视口。
            </p>
          ) : (
            <div className="grid max-h-44 gap-1.5 overflow-auto pr-0.5">
              {contextBuildings.map((b) => {
                const active = b.id === selectedBuildingId;
                return (
                  <div
                    key={b.id}
                    onClick={() => onSelectBuilding(b.id)}
                    className={`grid gap-1.5 rounded-[8px] border p-2 text-[10.5px] ${
                      active ? 'border-accent bg-accent-soft/25' : 'border-line bg-surface'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Input
                        aria-label={`周边建筑名称 ${b.name}`}
                        className="h-6 min-w-0 flex-1 px-1.5 text-[11px]"
                        value={b.name}
                        onChange={(e) => onUpdateBuilding(b.id, { name: e.target.value })}
                      />
                      <button
                        type="button"
                        className="shrink-0 text-[10px] text-danger hover:underline"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveBuilding(b.id);
                        }}
                      >
                        删除
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="grid gap-0.5 text-[10px] text-muted">
                        <span>高度（m）</span>
                        <Input
                          type="number"
                          aria-label={`${b.name}高度`}
                          min="3"
                          max="400"
                          step="1"
                          className="h-6 px-1.5 text-[11px]"
                          value={b.height}
                          onChange={(e) => {
                            const h = Number(e.target.value);
                            if (!Number.isFinite(h) || h <= 0) return;
                            onUpdateBuilding(b.id, {
                              height: h,
                              floors: Math.max(1, Math.round(h / 3.2)),
                            });
                          }}
                        />
                      </label>
                      <label className="grid gap-0.5 text-[10px] text-muted">
                        <span>层数</span>
                        <Input
                          type="number"
                          min="1"
                          max="120"
                          step="1"
                          className="h-6 px-1.5 text-[11px]"
                          value={b.floors ?? Math.max(1, Math.round(b.height / 3.2))}
                          onChange={(e) => {
                            const f = Number(e.target.value);
                            if (!Number.isFinite(f) || f < 1) return;
                            onUpdateBuilding(b.id, {
                              floors: Math.round(f),
                              height: Math.round(f * 3.2 * 10) / 10,
                            });
                          }}
                        />
                      </label>
                      <label className="grid gap-0.5 text-[10px] text-muted">
                        <span>性质</span>
                        <select
                          className="h-6 rounded-[6px] border border-line bg-surface px-1 text-[10.5px] text-ink outline-none focus:border-accent"
                          value={b.usage ?? 'residential'}
                          onChange={(e) =>
                            onUpdateBuilding(b.id, {
                              usage: e.target.value as SiteContextBuilding['usage'],
                            })
                          }
                        >
                          {(
                            Object.entries(USAGE_LABELS) as Array<
                              [NonNullable<SiteContextBuilding['usage']>, string]
                            >
                          ).map(([key, label]) => (
                            <option key={key} value={key}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {contextBuildings.length > 0 ? (
            <a
              href={projectPath(projectId, 'massing')}
              className="text-[10.5px] font-medium text-accent-strong hover:underline"
            >
              已在 3D 体块视口同步 {contextBuildings.length} 栋周边场地模型 →
            </a>
          ) : null}
        </div>

        {/* 3) 场地要素：景点 / 焦点 / 保留物 / 可改造物 */}
        <div className="grid gap-2 rounded-[9px] border border-line bg-surface-2/60 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
              <IconTarget size={12} className="text-accent" />
              <span>景点、焦点与保留/改造物</span>
            </span>
            <Button
              size="sm"
              variant={featuresDirty ? 'primary' : 'ghost'}
              className="h-6 px-2 text-[10.5px]"
              disabled={!featuresDirty || savingContext}
              onClick={onSaveFeatures}
            >
              {savingContext ? '保存中…' : '保存要素'}
            </Button>
          </div>

          <div className="flex flex-wrap gap-1">
            {(['viewpoint', 'focal', 'preserved', 'renovatable'] as SiteFeatureKind[]).map(
              (kind) => (
                <Button
                  key={kind}
                  size="sm"
                  variant={featurePickKind === kind ? 'primary' : undefined}
                  className="h-6 px-2 text-[10.5px]"
                  onClick={() => onToggleFeaturePick(kind)}
                >
                  + {FEATURE_KIND_META[kind].label}
                </Button>
              ),
            )}
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-[10.5px]"
              onClick={onAutoDetectFeatures}
            >
              <IconSparkles size={11} />
              <span>自动识别候选</span>
            </Button>
          </div>

          {features.length === 0 ? (
            <p className="text-[10.5px] leading-relaxed text-faint">
              点击上方类别后在画布落点，或点“自动识别候选”从异形红线、内洞与地形中提取保留物与焦点。
            </p>
          ) : (
            <div className="grid max-h-56 gap-1.5 overflow-auto pr-0.5">
              {features.map((f) => {
                const meta = FEATURE_KIND_META[f.kind];
                const active = f.id === selectedFeatureId;
                return (
                  <div
                    key={f.id}
                    onClick={() => onSelectFeature(f.id)}
                    className={`grid gap-1.5 rounded-[8px] border p-2 text-[10.5px] ${
                      active ? 'border-accent bg-accent-soft/25' : 'border-line bg-surface'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-medium ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <Input
                        aria-label={`要素名称 ${f.name}`}
                        className="h-6 min-w-0 flex-1 px-1.5 text-[11px]"
                        value={f.name}
                        onChange={(e) => onUpdateFeature(f.id, { name: e.target.value })}
                      />
                      <button
                        type="button"
                        className="shrink-0 text-[10px] text-danger hover:underline"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveFeature(f.id);
                        }}
                      >
                        删除
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-faint">
                      <span className="num">
                        ({num(f.x)}, {num(f.y)}) m
                      </span>
                      <label className="flex items-center gap-1">
                        <span>影响半径</span>
                        <input
                          type="number"
                          min="0"
                          max="200"
                          step="1"
                          value={f.radius ?? 4}
                          onChange={(e) => {
                            const r = Number(e.target.value);
                            if (Number.isFinite(r) && r >= 0) {
                              onUpdateFeature(f.id, { radius: r });
                            }
                          }}
                          className="num w-12 rounded border border-line bg-surface-2 px-1 py-0.5 text-right text-[10px] text-ink"
                        />
                        <span>m</span>
                      </label>
                    </div>
                    <textarea
                      rows={2}
                      aria-label={`${f.name}说明`}
                      placeholder={meta.placeholder}
                      value={f.note ?? ''}
                      onChange={(e) => onUpdateFeature(f.id, { note: e.target.value })}
                      className="w-full resize-none rounded-[6px] border border-line bg-surface-2/60 px-2 py-1 text-[10.5px] text-ink outline-none focus:border-accent"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
