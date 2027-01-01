import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import {
  ELEVATION_VIEW_META,
  FACADE_PRESETS,
  ROOF_FINISH_META,
  SHADING_STYLE_META,
  TERRACE_CANOPY_META,
  buildElevationDxf,
  buildInitialFacadeSpec,
  buildMultiViewElevationDxf,
  buildRoofPlanDxf,
  matchPresetFromStyleLeading,
  projectElevationView,
  projectRoofPlan,
  type ElevationView,
  type FacadeMaterialSpec,
  type FacadeShadingStyle,
  type RoofFinishStyle,
  type TerraceCanopyStyle,
} from '../../../lib/facade-elevation.js';
import {
  downloadTextFile,
  exportSvgElementToPng,
  serializeLayeredSvg,
} from '../../../lib/floor-plan-export.js';
import type { FloorPlanModel } from '../../../lib/floor-plan-model.js';
import { getSpatialSync, patchSpatialSync } from '../../../lib/spatial-sync.js';
import type { Massing, Project, StyleRecord } from '../../../lib/types.js';
import type { Facade3DHandle } from './Facade3DPreview.js';
import { FacadeElevationSvg } from './facade-elevation-svg.js';

const LazyFacade3DPreview = lazy(() =>
  import('./Facade3DPreview.js').then((m) => ({ default: m.Facade3DPreview })),
);

export interface FacadeElevationStudioProps {
  project: Project | undefined;
  latestMassing: Massing | null;
  latestStyle: StyleRecord | null;
  saving?: boolean;
  onSaveFacadeSpec?: (spec: FacadeMaterialSpec) => void | Promise<void>;
}

const VIEWS: ElevationView[] = [
  'south',
  'north',
  'east',
  'west',
  'roof',
  'section-aa',
  'section-bb',
];

export function FacadeElevationStudio({
  project,
  latestMassing,
  latestStyle,
  saving = false,
  onSaveFacadeSpec,
}: FacadeElevationStudioProps) {
  const [view, setView] = useState<ElevationView>(() =>
    project?.id ? getSpatialSync(project.id).elevationDir : 'south',
  );
  useEffect(() => {
    if (!project?.id) return;
    if (view === 'south' || view === 'north' || view === 'east' || view === 'west') {
      patchSpatialSync(project.id, { elevationDir: view });
    }
  }, [project?.id, view]);
  const [spec, setSpec] = useState<FacadeMaterialSpec>(() =>
    buildInitialFacadeSpec(project, latestStyle),
  );
  const [dirty, setDirty] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [displayMode, setDisplayMode] = useState<'split' | '2d' | '3d'>('split');
  const [showShadows, setShowShadows] = useState(true);
  const [showEntourage, setShowEntourage] = useState(true);
  const [showSuggestedOpenings, setShowSuggestedOpenings] = useState(true);
  const [showCallouts, setShowCallouts] = useState(true);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const facade3DRef = useRef<Facade3DHandle | null>(null);

  const hydratedKeyRef = useRef(
    `${project?.id ?? 0}:${Boolean(project?.site_data?.facadeSpec)}:${latestStyle?.id ?? 0}`,
  );
  useEffect(() => {
    const nextKey = `${project?.id ?? 0}:${Boolean(project?.site_data?.facadeSpec)}:${latestStyle?.id ?? 0}`;
    if (nextKey === hydratedKeyRef.current) return;
    if (dirty) return;
    setSpec(buildInitialFacadeSpec(project, latestStyle));
    hydratedKeyRef.current = nextKey;
  }, [project, latestStyle, dirty]);

  const savedFloorPlan =
    (project?.site_data?.floorPlan as FloorPlanModel | undefined) ?? null;

  const proj = useMemo(
    () => projectElevationView(latestMassing, savedFloorPlan, view, spec),
    [latestMassing, savedFloorPlan, view, spec],
  );

  const roofProj = useMemo(
    () => projectRoofPlan(latestMassing, savedFloorPlan, spec),
    [latestMassing, savedFloorPlan, spec],
  );

  const viewMeta = ELEVATION_VIEW_META[view];
  const isRoofPlan = viewMeta.isRoofPlan;

  const updateSpec = (patch: Partial<FacadeMaterialSpec>) => {
    setSpec((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  const applyPreset = (preset: FacadeMaterialSpec) => {
    setSpec({ ...preset });
    setDirty(true);
    setExportNotice(`已切换至「${preset.presetName}」五立面与客装材质方案`);
  };

  const handleMatchFromStyle = () => {
    const matched = matchPresetFromStyleLeading(latestStyle?.leading ?? []);
    applyPreset(matched);
  };

  const handleSave = async () => {
    if (!onSaveFacadeSpec) return;
    try {
      await onSaveFacadeSpec(spec);
      setDirty(false);
    } catch (e) {
      setExportNotice(e instanceof Error ? `保存失败：${e.message}` : '保存失败，请重试');
    }
  };

  const exportStem = `project-${project?.id ?? 'elev'}-${view}`;

  const handleExportDxf = () => {
    const dxf = isRoofPlan ? buildRoofPlanDxf(roofProj, spec) : buildElevationDxf(proj, spec);
    downloadTextFile(dxf, `${exportStem}-cad-layers.dxf`, 'application/dxf;charset=utf-8');
    setExportNotice(
      isRoofPlan
        ? `已导出分图层第五立面 .DXF（含 A-ROOF-OUTLINE / A-ROOF-TERRACE / A-ROOF-CANOPY / A-ROOF-RIDGE）`
        : `已导出分图层 ${viewMeta.short} .DXF（含 A-ELEV-OUTLINE / A-ELEV-OPEN / A-ELEV-LEVEL / A-ELEV-GRID）`,
    );
  };

  const handleExportAllElevationsDxf = () => {
    const dxf = buildMultiViewElevationDxf(latestMassing, savedFloorPlan, spec, project?.name);
    downloadTextFile(
      dxf,
      `project-${project?.id ?? 'elev'}-all-elevations-sections-cad.dxf`,
      'application/dxf;charset=utf-8',
    );
    setExportNotice('已导出全套 2×3 合图 .DXF（四向立面 + A-A/B-B 剖面）');
  };

  const handleExportSvg = () => {
    const el = svgRef.current;
    if (!el) return;
    const serialized = serializeLayeredSvg(el);
    downloadTextFile(serialized, `${exportStem}-layered.svg`, 'image/svg+xml;charset=utf-8');
    setExportNotice(`已导出分层 ${viewMeta.short} .SVG（可直接导入 Illustrator / Figma 编辑）`);
  };

  const handleExportPng = async () => {
    const el = svgRef.current;
    if (!el) return;
    setExporting(true);
    try {
      const caption = isRoofPlan
        ? `${viewMeta.label} · 屋面 ${roofProj.totalRoofAreaM2}㎡ · 露台 ${roofProj.terraceAreaM2}㎡ · ${ROOF_FINISH_META[spec.roofFinish]} · ${TERRACE_CANOPY_META[spec.terraceCanopy]}`
        : `${viewMeta.label} · 总高 ${proj.maxHeightM.toFixed(2)}m · 面宽 ${proj.spanM.toFixed(1)}m · ${spec.presetName} · 窗墙比 ${proj.wwrPct}%`;
      await exportSvgElementToPng(el, `${exportStem}-hd.png`, caption);
      setExportNotice(`已导出 2400×1600 白底 ${viewMeta.short} 高清图（PNG）`);
    } catch (e) {
      setExportNotice(e instanceof Error ? e.message : '高清图导出失败');
    } finally {
      setExporting(false);
    }
  };

  const handleExport3DPng = async () => {
    if (!facade3DRef.current) {
      setExportNotice('请先切换至「2D + 3D 联动」或「3D 建筑外观」模式后再导出 3D 效果图');
      return;
    }
    setExporting(true);
    try {
      await facade3DRef.current.capturePng(`${exportStem}-3d.png`);
      setExportNotice(`已导出 1920×1280 3D 立面效果图（PNG）`);
    } catch (e) {
      setExportNotice(e instanceof Error ? e.message : '3D 效果图导出失败');
    } finally {
      setExporting(false);
    }
  };

  const wwrDelta = Math.round((proj.wwrPct - spec.targetWwrPct) * 10) / 10;

  return (
    <Pane
      role="primary"
      eyebrow="5-FACADE, ROOF & MATERIAL STUDIO · 五立面（含屋顶与露台）/ 剖面联动与建筑客装材质控制"
      title={
        isRoofPlan
          ? `${viewMeta.label}（屋面 ${roofProj.totalRoofAreaM2} ㎡ · 露台 ${roofProj.terraceAreaM2} ㎡）`
          : `${viewMeta.label}（总高 ${proj.maxHeightM.toFixed(2)} m · 面宽 ${proj.spanM.toFixed(1)} m）`
      }
      note={`联动上游三维体块与深化阶段平面构件（墙/门窗/轴网/楼梯） · 当前方案：${spec.presetName}`}
      actions={
        <>
          {latestStyle ? (
            <Button size="sm" variant="secondary" onClick={handleMatchFromStyle}>
              按风格评估自动配色
            </Button>
          ) : null}
          {onSaveFacadeSpec ? (
            <Button
              size="sm"
              variant="primary"
              disabled={saving || !dirty}
              onClick={() => void handleSave()}
            >
              {saving ? '保存中…' : dirty ? '保存立面与材质方案' : '已保存'}
            </Button>
          ) : null}
        </>
      }
      bodyClassName="grid gap-3.5 p-4"
    >
      {/* 1. 视角切换条（五立面 + 两剖面）+ 关键技术指标 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/55 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1">
          {VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                view === v
                  ? 'bg-accent text-surface shadow-card'
                  : 'bg-surface text-muted hover:text-ink'
              }`}
            >
              {ELEVATION_VIEW_META[v].short}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 text-[10.5px]">
            <button
              type="button"
              aria-pressed={showShadows}
              onClick={() => setShowShadows((v) => !v)}
              className={`rounded border px-1.5 py-0.5 font-medium transition-colors ${
                showShadows ? 'border-accent/40 bg-accent-soft text-ink' : 'border-line bg-surface text-muted hover:text-ink'
              }`}
            >
              光影阴影
            </button>
            {!isRoofPlan && !viewMeta.isSection ? (
              <>
                <button
                  type="button"
                  aria-pressed={showEntourage}
                  onClick={() => setShowEntourage((v) => !v)}
                  className={`rounded border px-1.5 py-0.5 font-medium transition-colors ${
                    showEntourage ? 'border-accent/40 bg-accent-soft text-ink' : 'border-line bg-surface text-muted hover:text-ink'
                  }`}
                >
                  配景尺度
                </button>
                <button
                  type="button"
                  aria-pressed={showSuggestedOpenings}
                  onClick={() => setShowSuggestedOpenings((v) => !v)}
                  className={`rounded border px-1.5 py-0.5 font-medium transition-colors ${
                    showSuggestedOpenings ? 'border-accent/40 bg-accent-soft text-ink' : 'border-line bg-surface text-muted hover:text-ink'
                  }`}
                >
                  示意开窗
                </button>
                <button
                  type="button"
                  aria-pressed={showCallouts}
                  onClick={() => setShowCallouts((v) => !v)}
                  className={`rounded border px-1.5 py-0.5 font-medium transition-colors ${
                    showCallouts ? 'border-accent/40 bg-accent-soft text-ink' : 'border-line bg-surface text-muted hover:text-ink'
                  }`}
                >
                  构造标注
                </button>
              </>
            ) : null}
          </div>

          <div className="flex items-center rounded-md border border-line bg-surface p-0.5 text-[10.5px]">
            {(
              [
                ['2d', '2D 制图'],
                ['split', '2D + 3D'],
                ['3d', '3D 外观'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={displayMode === k}
                onClick={() => setDisplayMode(k)}
                className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                  displayMode === k ? 'bg-accent text-surface' : 'text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {isRoofPlan ? (
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
              <span>
                屋面总面积 <strong className="num text-ink">{roofProj.totalRoofAreaM2}㎡</strong>
              </span>
              <span>
                露台面积 <strong className="num text-ink">{roofProj.terraceAreaM2}㎡</strong>
              </span>
              <span>
                找坡 <strong className="num text-ink">{spec.roofSlopePct}%</strong>
              </span>
              <span>
                顶盖构架 <strong className="text-ink">{TERRACE_CANOPY_META[spec.terraceCanopy]}</strong>
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
              <span>
                建筑总高 <strong className="num text-ink">{proj.maxHeightM.toFixed(2)}m</strong>
              </span>
              <span>
                实测窗墙比{' '}
                <strong className="num text-ink">{proj.wwrPct}%</strong>
                <span className="ml-1 text-[10.5px] text-faint">
                  （目标 {spec.targetWwrPct}%{proj.openings.length === 0 ? ' · 待平面开窗' : wwrDelta > 8 ? ' · 偏高' : ''}）
                </span>
              </span>
              <span>
                模数 <strong className="num text-ink">{spec.moduleM}m</strong>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 2. 2D 建筑制图与 3D 立面外观实时联动视口 */}
      <div className={displayMode === 'split' ? 'grid gap-3 xl:grid-cols-2' : 'grid'}>
        {displayMode !== '3d' ? (
          <div className="overflow-hidden rounded-xl border border-line bg-white">
            <FacadeElevationSvg
              svgRef={svgRef}
              proj={proj}
              roofProj={roofProj}
              spec={spec}
              showShadows={showShadows}
              showEntourage={showEntourage}
              showSuggestedOpenings={showSuggestedOpenings}
              showCallouts={showCallouts}
              className={
                displayMode === 'split'
                  ? 'h-[460px] w-full select-none lg:h-[calc(100vh-395px)] lg:min-h-[380px] lg:max-h-[580px]'
                  : 'h-[520px] w-full select-none lg:h-[calc(100vh-365px)] lg:min-h-[410px] lg:max-h-[620px]'
              }
            />
          </div>
        ) : null}

        {displayMode !== '2d' ? (
          <div className="overflow-hidden rounded-xl border border-line bg-surface-2">
            <Suspense
              fallback={
                <div
                  className={`flex ${
                    displayMode === 'split'
                      ? 'h-[460px] lg:h-[calc(100vh-395px)] lg:min-h-[380px] lg:max-h-[580px]'
                      : 'h-[520px] lg:h-[calc(100vh-365px)] lg:min-h-[410px] lg:max-h-[620px]'
                  } items-center justify-center text-xs text-muted`}
                >
                  正在加载 3D 立面外观引擎…
                </div>
              }
            >
              <LazyFacade3DPreview
                latestMassing={latestMassing}
                floorPlan={savedFloorPlan}
                spec={spec}
                activeView={view}
                showShadows={showShadows}
                showEntourage={showEntourage}
                showSuggestedOpenings={showSuggestedOpenings}
                heightClassName={
                  displayMode === 'split'
                    ? 'h-[460px] lg:h-[calc(100vh-395px)] lg:min-h-[380px] lg:max-h-[580px]'
                    : 'h-[520px] lg:h-[calc(100vh-365px)] lg:min-h-[410px] lg:max-h-[620px]'
                }
                viewerRef={facade3DRef}
              />
            </Suspense>
          </div>
        ) : null}
      </div>

      {/* 3. 建筑五立面（含屋顶与露台）与客装室内主材控制板 */}
      <div className="grid gap-3 rounded-lg border border-line bg-surface-2/40 p-3 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-ink">材质风格预设：</span>
          {FACADE_PRESETS.map((p) => (
            <button
              key={p.presetId}
              type="button"
              onClick={() => applyPreset(p)}
              className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors ${
                spec.presetId === p.presetId
                  ? 'border-accent bg-accent-soft font-semibold text-ink'
                  : 'border-line bg-surface text-muted hover:text-ink'
              }`}
            >
              <span
                className="inline-block h-2.5 w-2.5 rounded-full border border-black/15"
                style={{ backgroundColor: p.exteriorWallColor }}
              />
              {p.presetName}
            </button>
          ))}
        </div>

        {/* 第一行：外立面与室内主材 */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1 text-[11px] text-muted">
            外墙主材
            <div className="flex items-center gap-1.5">
              <input
                aria-label="外墙主材色"
                type="color"
                value={spec.exteriorWallColor}
                onChange={(e) => updateSpec({ exteriorWallColor: e.target.value })}
                className="h-7 w-8 cursor-pointer rounded border border-line bg-surface p-0.5"
              />
              <Input
                aria-label="外墙主材名称"
                value={spec.exteriorWallName}
                onChange={(e) => updateSpec({ exteriorWallName: e.target.value })}
                className="h-7 flex-1 text-xs"
              />
            </div>
          </label>

          <label className="grid gap-1 text-[11px] text-muted">
            立面遮阳与分格
            <div className="flex items-center gap-1.5">
              <select
                aria-label="立面遮阳形式"
                value={spec.shadingStyle}
                onChange={(e) => updateSpec({ shadingStyle: e.target.value as FacadeShadingStyle })}
                className="h-7 flex-1 rounded border border-line bg-surface px-2 text-xs text-ink"
              >
                {(Object.keys(SHADING_STYLE_META) as FacadeShadingStyle[]).map((k) => (
                  <option key={k} value={k}>
                    {SHADING_STYLE_META[k]}
                  </option>
                ))}
              </select>
              <Input
                aria-label="立面分格模数"
                type="number"
                min={0.8}
                max={6}
                step={0.2}
                value={spec.moduleM}
                onChange={(e) =>
                  updateSpec({ moduleM: Math.max(0.8, Number(e.target.value) || 2.4) })
                }
                className="num h-7 w-14 text-xs"
              />
              <span>m</span>
            </div>
          </label>

          <label className="grid gap-1 text-[11px] text-muted">
            女儿墙高度 / 目标窗墙比
            <div className="flex items-center gap-1.5">
              <Input
                aria-label="女儿墙高度"
                type="number"
                min={0}
                max={3}
                step={0.1}
                value={spec.parapetHeightM}
                onChange={(e) =>
                  updateSpec({ parapetHeightM: Math.max(0, Number(e.target.value) || 0) })
                }
                className="num h-7 w-14 text-xs"
              />
              <span>m ·</span>
              <Input
                aria-label="目标窗墙比"
                type="number"
                min={10}
                max={80}
                step={2}
                value={spec.targetWwrPct}
                onChange={(e) =>
                  updateSpec({
                    targetWwrPct: Math.max(10, Math.min(80, Number(e.target.value) || 35)),
                  })
                }
                className="num h-7 w-14 text-xs"
              />
              <span>%</span>
            </div>
          </label>

          <label className="grid gap-1 text-[11px] text-muted">
            客装室内主材（地 / 墙 / 顶）
            <Input
              aria-label="客装室内地坪主材"
              value={`${spec.interiorFloorName} · ${spec.interiorWallName}`}
              onChange={(e) => {
                const [floor, ...rest] = e.target.value.split('·');
                updateSpec({
                  interiorFloorName: (floor ?? '').trim(),
                  interiorWallName: rest.join('·').trim() || spec.interiorWallName,
                });
              }}
              className="h-7 text-xs"
            />
          </label>
        </div>

        {/* 第二行：第五立面（屋顶与露台/顶盖构架）控制 */}
        <div className="grid gap-2.5 border-t border-line/70 pt-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1 text-[11px] text-muted">
            第五立面 · 屋面饰面
            <select
              aria-label="屋面饰面形式"
              value={spec.roofFinish}
              onChange={(e) => updateSpec({ roofFinish: e.target.value as RoofFinishStyle })}
              className="h-7 rounded border border-line bg-surface px-2 text-xs text-ink"
            >
              {(Object.keys(ROOF_FINISH_META) as RoofFinishStyle[]).map((k) => (
                <option key={k} value={k}>
                  {ROOF_FINISH_META[k]}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1 text-[11px] text-muted">
            露台 / 屋顶顶盖构架
            <select
              aria-label="露台与屋顶构架"
              value={spec.terraceCanopy}
              onChange={(e) => updateSpec({ terraceCanopy: e.target.value as TerraceCanopyStyle })}
              className="h-7 rounded border border-line bg-surface px-2 text-xs text-ink"
            >
              {(Object.keys(TERRACE_CANOPY_META) as TerraceCanopyStyle[]).map((k) => (
                <option key={k} value={k}>
                  {TERRACE_CANOPY_META[k]}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1 text-[11px] text-muted">
            顶盖构架高度 / 排水找坡
            <div className="flex items-center gap-1.5">
              <Input
                aria-label="屋顶构架高度"
                type="number"
                min={0.8}
                max={6}
                step={0.1}
                value={spec.canopyHeightM}
                onChange={(e) =>
                  updateSpec({ canopyHeightM: Math.max(0.8, Number(e.target.value) || 2.8) })
                }
                className="num h-7 w-14 text-xs"
              />
              <span>m ·</span>
              <Input
                aria-label="屋面排水找坡"
                type="number"
                min={1}
                max={15}
                step={0.5}
                value={spec.roofSlopePct}
                onChange={(e) =>
                  updateSpec({ roofSlopePct: Math.max(1, Number(e.target.value) || 2) })
                }
                className="num h-7 w-14 text-xs"
              />
              <span>%</span>
            </div>
          </label>

          <label className="grid gap-1 text-[11px] text-muted">
            屋顶 / 露台铺装主材
            <Input
              aria-label="露台铺装主材"
              value={spec.terraceFinishName}
              onChange={(e) => updateSpec({ terraceFinishName: e.target.value })}
              className="h-7 text-xs"
            />
          </label>
        </div>
      </div>

      {/* 4. 五立面 / 剖面图纸导出栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/45 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-ink">立面/屋顶/剖面直接导出：</span>
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExportDxf}>
            导出分图层 .DXF（CAD）
          </Button>
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExportAllElevationsDxf}>
            全套立面/剖面合图 .DXF
          </Button>
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExportSvg}>
            导出分层 .SVG
          </Button>
          <Button size="sm" variant="secondary" disabled={exporting || displayMode === '3d'} onClick={handleExportPng}>
            导出高清图（PNG）
          </Button>
          <Button size="sm" variant="secondary" disabled={exporting || displayMode === '2d'} onClick={handleExport3DPng}>
            导出 3D 效果图（PNG）
          </Button>
        </div>
        {exportNotice ? <span className="text-[11px] font-medium text-accent">{exportNotice}</span> : null}
      </div>
    </Pane>
  );
}
