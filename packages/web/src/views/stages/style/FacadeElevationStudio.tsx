import { useEffect, useMemo, useRef, useState } from 'react';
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
import type { Massing, Project, StyleRecord } from '../../../lib/types.js';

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
  const [view, setView] = useState<ElevationView>('south');
  const [spec, setSpec] = useState<FacadeMaterialSpec>(() =>
    buildInitialFacadeSpec(project, latestStyle),
  );
  const [dirty, setDirty] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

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
  const isSection = viewMeta.isSection;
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

  // 立面/剖面 SVG 坐标系：水平为 u，竖直向上为 z，映射到 SVG y = topZ - z
  const padLeft = Math.max(5.5, proj.spanM * 0.22);
  const padRight = Math.max(3.0, proj.spanM * 0.12);
  const padTop = Math.max(2.6, proj.maxHeightM * 0.16);
  const padBottom = 3.2;
  const vbX = proj.minU - padLeft;
  const vbW = proj.spanM + padLeft + padRight;
  const topZ = proj.maxHeightM + padTop;
  const vbH = topZ + padBottom;
  const toY = (z: number) => topZ - z;

  // 第五立面（屋顶平面）SVG 坐标系
  const roofPad = Math.max(3.4, Math.max(roofProj.spanX, roofProj.spanY) * 0.18);
  const roofVbX = roofProj.minX - roofPad;
  const roofVbY = roofProj.minY - roofPad;
  const roofVbW = roofProj.spanX + roofPad * 2;
  const roofVbH = roofProj.spanY + roofPad * 2;

  const wwrDelta = Math.round((proj.wwrPct - spec.targetWwrPct) * 10) / 10;

  const roofFillForBlock = (isTerrace: boolean) => {
    if (spec.roofFinish === 'green') return 'url(#roof-green-pattern)';
    if (spec.roofFinish === 'solar') return 'url(#roof-solar-pattern)';
    if (spec.roofFinish === 'terrace' || isTerrace) return 'url(#roof-terrace-pattern)';
    if (spec.roofFinish === 'pitched-tile') return spec.roofColor;
    return '#e2e8f0';
  };

  return (
    <Pane
      role="primary"
      eyebrow="5-FACADE, ROOF & MATERIAL STUDIO · 五立面（含屋顶与露台）/ 剖面联动与建筑客装材质控制"
      title={
        isRoofPlan
          ? `${viewMeta.label}（屋面 ${roofProj.totalRoofAreaM2} ㎡ · 露台 ${roofProj.terraceAreaM2} ㎡）`
          : `${viewMeta.label}（总高 ${proj.maxHeightM.toFixed(2)} m · 面宽 ${proj.spanM.toFixed(1)} m）`
      }
      note={`联动上游三维体块与第 7 阶段平面构件（墙/门窗/轴网/楼梯） · 当前方案：${spec.presetName}`}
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

      {/* 2. 分层建筑制图视口（第五立面屋顶平面 OR 四向立面/两向剖面） */}
      <div className="overflow-hidden rounded-xl border border-line bg-white">
        {isRoofPlan ? (
          <svg
            ref={svgRef}
            viewBox={`${roofVbX} ${roofVbY} ${roofVbW} ${roofVbH}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-[360px] w-full select-none"
            role="img"
            aria-label={`${viewMeta.label} 建筑图纸`}
          >
            <defs>
              <pattern id="roof-green-pattern" width="1.2" height="1.2" patternUnits="userSpaceOnUse">
                <rect width="1.2" height="1.2" fill="#dcfce7" />
                <circle cx="0.35" cy="0.35" r="0.16" fill="#86efac" />
                <circle cx="0.9" cy="0.85" r="0.14" fill="#4ade80" />
              </pattern>
              <pattern id="roof-terrace-pattern" width="0.8" height="0.8" patternUnits="userSpaceOnUse">
                <rect width="0.8" height="0.8" fill="#f5ebe0" />
                <line x1="0" y1="0.4" x2="0.8" y2="0.4" stroke="#d6bfa8" strokeWidth="0.06" />
              </pattern>
              <pattern id="roof-solar-pattern" width="1.4" height="0.9" patternUnits="userSpaceOnUse">
                <rect width="1.4" height="0.9" fill="#e2e8f0" />
                <rect x="0.1" y="0.1" width="1.2" height="0.58" fill="#1e3a8a" fillOpacity="0.72" stroke="#60a5fa" strokeWidth="0.05" />
              </pattern>
            </defs>

            {/* 01 双向轴网 */}
            <g id="01_Axes_双向轴网">
              {roofProj.gridXLines.map((gx) => (
                <g key={gx.id}>
                  <line
                    x1={gx.u}
                    y1={roofProj.minY - roofPad * 0.55}
                    x2={gx.u}
                    y2={roofProj.maxY + roofPad * 0.55}
                    stroke="#ef4444"
                    strokeOpacity="0.3"
                    strokeWidth="0.05"
                    strokeDasharray="0.9 0.3 0.14 0.3"
                  />
                  <circle
                    cx={gx.u}
                    cy={roofProj.maxY + roofPad * 0.72}
                    r={0.56}
                    fill="#ffffff"
                    stroke="#ef4444"
                    strokeWidth="0.06"
                  />
                  <text
                    x={gx.u}
                    y={roofProj.maxY + roofPad * 0.72 + 0.2}
                    textAnchor="middle"
                    fontSize="0.58"
                    fill="#dc2626"
                    fontWeight="700"
                  >
                    {gx.label}
                  </text>
                </g>
              ))}
              {roofProj.gridYLines.map((gy) => (
                <g key={gy.id}>
                  <line
                    x1={roofProj.minX - roofPad * 0.55}
                    y1={gy.u}
                    x2={roofProj.maxX + roofPad * 0.55}
                    y2={gy.u}
                    stroke="#ef4444"
                    strokeOpacity="0.3"
                    strokeWidth="0.05"
                    strokeDasharray="0.9 0.3 0.14 0.3"
                  />
                  <circle
                    cx={roofProj.minX - roofPad * 0.72}
                    cy={gy.u}
                    r={0.56}
                    fill="#ffffff"
                    stroke="#ef4444"
                    strokeWidth="0.06"
                  />
                  <text
                    x={roofProj.minX - roofPad * 0.72}
                    y={gy.u + 0.2}
                    textAnchor="middle"
                    fontSize="0.58"
                    fill="#dc2626"
                    fontWeight="700"
                  >
                    {gy.label}
                  </text>
                </g>
              ))}
            </g>

            {/* 02 屋面轮廓与女儿墙/露台区 */}
            <g id="02_Roof_屋面与露台">
              {roofProj.blocks.map((b) => {
                const w = b.x1 - b.x0;
                const d = b.y1 - b.y0;
                const parapetW = 0.35;
                return (
                  <g key={b.id}>
                    <rect
                      x={b.x0}
                      y={b.y0}
                      width={w}
                      height={d}
                      fill={spec.roofColor}
                      stroke="#0f172a"
                      strokeWidth="0.16"
                    />
                    {b.roofType === 'flat' && w > parapetW * 4 && d > parapetW * 4 ? (
                      <rect
                        x={b.x0 + parapetW}
                        y={b.y0 + parapetW}
                        width={w - parapetW * 2}
                        height={d - parapetW * 2}
                        fill={roofFillForBlock(b.isTerrace)}
                        stroke="#475569"
                        strokeWidth="0.08"
                      />
                    ) : null}
                  </g>
                );
              })}
            </g>

            {/* 03 屋脊线与排水找坡线 */}
            <g id="03_Ridge_屋脊与找坡">
              {roofProj.blocks.map((b) => {
                const midX = (b.x0 + b.x1) / 2;
                const midY = (b.y0 + b.y1) / 2;
                if (b.roofType === 'gable') {
                  return (
                    <line
                      key={b.id}
                      x1={b.x0}
                      y1={midY}
                      x2={b.x1}
                      y2={midY}
                      stroke="#0f172a"
                      strokeWidth="0.14"
                    />
                  );
                }
                if (b.roofType === 'hip') {
                  const inset = Math.min((b.x1 - b.x0) * 0.25, (b.y1 - b.y0) * 0.35);
                  return (
                    <g key={b.id} stroke="#0f172a" strokeWidth="0.12">
                      <line x1={b.x0 + inset} y1={midY} x2={b.x1 - inset} y2={midY} />
                      <line x1={b.x0} y1={b.y0} x2={b.x0 + inset} y2={midY} />
                      <line x1={b.x0} y1={b.y1} x2={b.x0 + inset} y2={midY} />
                      <line x1={b.x1} y1={b.y0} x2={b.x1 - inset} y2={midY} />
                      <line x1={b.x1} y1={b.y1} x2={b.x1 - inset} y2={midY} />
                    </g>
                  );
                }
                // 平屋面排水找坡分水线
                return (
                  <g key={b.id} stroke="#64748b" strokeWidth="0.05" strokeDasharray="0.45 0.25">
                    <line x1={b.x0 + 0.4} y1={b.y0 + 0.4} x2={midX} y2={midY} />
                    <line x1={b.x1 - 0.4} y1={b.y0 + 0.4} x2={midX} y2={midY} />
                    <line x1={b.x0 + 0.4} y1={b.y1 - 0.4} x2={midX} y2={midY} />
                    <line x1={b.x1 - 0.4} y1={b.y1 - 0.4} x2={midX} y2={midY} />
                  </g>
                );
              })}
            </g>

            {/* 04 露台构架 / 采光天窗 / 退台雨棚 */}
            <g id="04_Canopy_露台构架与天窗">
              {roofProj.canopies.map((c) => {
                const w = c.x1 - c.x0;
                const d = c.y1 - c.y0;
                const bars: number[] = [];
                if (c.style === 'pergola') {
                  const step = Math.max(0.6, spec.moduleM * 0.45);
                  for (let x = c.x0 + step; x < c.x1 - 0.15; x += step) bars.push(x);
                }
                return (
                  <g key={c.id}>
                    <rect
                      x={c.x0}
                      y={c.y0}
                      width={w}
                      height={d}
                      fill={
                        c.style === 'skylight'
                          ? spec.glazingColor
                          : c.style === 'pavilion'
                            ? spec.accentColor
                            : '#ffffff'
                      }
                      fillOpacity={c.style === 'pergola' ? 0.25 : 0.72}
                      stroke={spec.frameColor}
                      strokeWidth="0.12"
                    />
                    {c.style === 'pergola'
                      ? bars.map((x, idx) => (
                          <line
                            key={idx}
                            x1={x}
                            y1={c.y0}
                            x2={x}
                            y2={c.y1}
                            stroke={spec.accentColor}
                            strokeWidth="0.09"
                          />
                        ))
                      : null}
                    {c.style === 'skylight' ? (
                      <g stroke={spec.frameColor} strokeWidth="0.07">
                        <line x1={c.x0} y1={c.y0} x2={c.x1} y2={c.y1} />
                        <line x1={c.x0} y1={c.y1} x2={c.x1} y2={c.y0} />
                      </g>
                    ) : null}
                  </g>
                );
              })}
            </g>

            {/* 05 出屋面楼梯间 */}
            <g id="05_RoofStairs_出屋面楼梯间">
              {roofProj.roofStairs.map((st) => (
                <g key={st.id}>
                  <rect
                    x={st.x0}
                    y={st.y0}
                    width={st.x1 - st.x0}
                    height={st.y1 - st.y0}
                    fill="#cbd5e1"
                    stroke="#0f172a"
                    strokeWidth="0.12"
                  />
                  <text
                    x={(st.x0 + st.x1) / 2}
                    y={(st.y0 + st.y1) / 2 + 0.18}
                    textAnchor="middle"
                    fontSize="0.52"
                    fill="#0f172a"
                    fontWeight="600"
                  >
                    出屋面梯间
                  </text>
                </g>
              ))}
            </g>

            {/* 06 屋顶标高标注与指北针 */}
            <g id="06_Anno_屋顶标高与指北针">
              {roofProj.blocks.map((b) => (
                <text
                  key={b.id}
                  x={b.x0 + 0.7}
                  y={b.y0 + 1.25}
                  fontSize="0.56"
                  fill="#0f172a"
                  fontWeight="700"
                >
                  {b.isTerrace ? '上人露台' : '屋面'} +{b.elev.toFixed(2)}（i={spec.roofSlopePct}%）
                </text>
              ))}
              {/* 指北针 */}
              <g transform={`translate(${roofProj.maxX + roofPad * 0.55}, ${roofProj.minY - roofPad * 0.35})`}>
                <circle cx="0" cy="0" r="0.72" fill="#ffffff" stroke="#0f172a" strokeWidth="0.08" />
                <polygon points="0,-0.62 -0.22,0.18 0,0.02 0.22,0.18" fill="#0f172a" />
                <text x="0" y="-0.92" textAnchor="middle" fontSize="0.55" fill="#0f172a" fontWeight="700">
                  N
                </text>
              </g>
            </g>
          </svg>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`${vbX} 0 ${vbW} ${vbH}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-[360px] w-full select-none"
            role="img"
            aria-label={`${viewMeta.label} 建筑图纸`}
          >
            <defs>
              <pattern id="elev-section-hatch" width="0.5" height="0.5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="0.5" stroke="#475569" strokeWidth="0.08" />
              </pattern>
            </defs>

            {/* 背景微弱天空渐变层（仅立面） */}
            <rect
              x={vbX}
              y={0}
              width={vbW}
              height={toY(0)}
              fill={isSection ? '#ffffff' : '#f8fafc'}
            />

            {/* 01 楼层标高线 */}
            <g id="01_Levels_标高线">
              {proj.levels.map((lv) => {
                const y = toY(lv.elev);
                return (
                  <g key={lv.floor}>
                    <line
                      x1={proj.minU - padLeft * 0.78}
                      y1={y}
                      x2={proj.maxU + padRight * 0.65}
                      y2={y}
                      stroke="#94a3b8"
                      strokeWidth="0.045"
                      strokeDasharray="0.7 0.3"
                    />
                    <polygon
                      points={`${proj.minU - padLeft * 0.66},${y} ${proj.minU - padLeft * 0.66 - 0.32},${y - 0.36} ${proj.minU - padLeft * 0.66 + 0.32},${y - 0.36}`}
                      fill="none"
                      stroke="#475569"
                      strokeWidth="0.06"
                    />
                    <text
                      x={proj.minU - padLeft * 0.66 + 0.45}
                      y={y - 0.14}
                      fontSize="0.58"
                      fill="#334155"
                      fontWeight="600"
                    >
                      {lv.label} {lv.elev === 0 ? '±0.000' : `+${lv.elev.toFixed(2)}`}
                    </text>
                  </g>
                );
              })}
              <line
                x1={proj.minU - padLeft * 0.78}
                y1={toY(proj.maxHeightM)}
                x2={proj.maxU + padRight * 0.65}
                y2={toY(proj.maxHeightM)}
                stroke="#64748b"
                strokeWidth="0.05"
                strokeDasharray="0.5 0.25"
              />
              <text
                x={proj.minU - padLeft * 0.66 + 0.45}
                y={toY(proj.maxHeightM) - 0.18}
                fontSize="0.58"
                fill="#0f172a"
                fontWeight="700"
              >
                屋顶 +{proj.maxHeightM.toFixed(2)}
              </text>
            </g>

            {/* 02 建筑轴号 */}
            <g id="02_Axes_轴号">
              {proj.gridLines.map((g) => (
                <g key={g.id}>
                  <line
                    x1={g.u}
                    y1={toY(proj.maxHeightM) - 0.6}
                    x2={g.u}
                    y2={toY(0) + 1.15}
                    stroke="#ef4444"
                    strokeOpacity="0.32"
                    strokeWidth="0.045"
                    strokeDasharray="0.9 0.3 0.14 0.3"
                  />
                  <circle
                    cx={g.u}
                    cy={toY(0) + 1.75}
                    r={0.58}
                    fill="#ffffff"
                    stroke="#ef4444"
                    strokeWidth="0.06"
                  />
                  <text
                    x={g.u}
                    y={toY(0) + 1.96}
                    textAnchor="middle"
                    fontSize="0.62"
                    fill="#dc2626"
                    fontWeight="700"
                  >
                    {g.label}
                  </text>
                </g>
              ))}
            </g>

            {/* 03 立面/剖面建筑体块与屋顶露台构架 */}
            <g id="03_Massing_立面体块">
              {proj.blocks.map((b) => {
                const w = b.u1 - b.u0;
                const h = b.z1 - b.z0;
                const yTop = toY(b.z1);
                const canopyInset = Math.max(1.2, w * 0.22);
                const showCanopy = b.roofType === 'flat' && spec.terraceCanopy !== 'none' && w >= 4;
                const canopyTopY = toY(b.z1 + Math.max(0.8, spec.canopyHeightM));
                return (
                  <g key={b.id}>
                    <rect
                      x={b.u0}
                      y={yTop}
                      width={w}
                      height={h}
                      fill={isSection ? '#f8fafc' : spec.exteriorWallColor}
                      stroke="#0f172a"
                      strokeWidth={isSection && b.isCut ? 0.18 : 0.11}
                    />
                    {/* 屋顶 / 女儿墙 */}
                    {b.roofType === 'gable' || b.roofType === 'hip' ? (
                      <polygon
                        points={`${b.u0},${yTop} ${(b.u0 + b.u1) / 2},${toY(b.z1 + b.roofHeight)} ${b.u1},${yTop}`}
                        fill={spec.roofColor}
                        stroke="#0f172a"
                        strokeWidth="0.11"
                      />
                    ) : b.roofType === 'shed' ? (
                      <polygon
                        points={`${b.u0},${yTop} ${b.u1},${toY(b.z1 + b.roofHeight)} ${b.u1},${yTop}`}
                        fill={spec.roofColor}
                        stroke="#0f172a"
                        strokeWidth="0.11"
                      />
                    ) : (
                      <>
                        {/* 平屋面露台构架 / 采光天窗 / 雨棚剪影 */}
                        {showCanopy ? (
                          spec.terraceCanopy === 'skylight' ? (
                            <polygon
                              points={`${b.u0 + canopyInset},${yTop} ${(b.u0 + b.u1) / 2},${canopyTopY} ${b.u1 - canopyInset},${yTop}`}
                              fill={spec.glazingColor}
                              fillOpacity="0.82"
                              stroke={spec.frameColor}
                              strokeWidth="0.1"
                            />
                          ) : (
                            <g>
                              <line
                                x1={b.u0 + canopyInset + 0.2}
                                y1={yTop}
                                x2={b.u0 + canopyInset + 0.2}
                                y2={canopyTopY}
                                stroke={spec.frameColor}
                                strokeWidth="0.12"
                              />
                              <line
                                x1={b.u1 - canopyInset - 0.2}
                                y1={yTop}
                                x2={b.u1 - canopyInset - 0.2}
                                y2={canopyTopY}
                                stroke={spec.frameColor}
                                strokeWidth="0.12"
                              />
                              <rect
                                x={b.u0 + canopyInset - 0.2}
                                y={canopyTopY}
                                width={w - canopyInset * 2 + 0.4}
                                height={spec.terraceCanopy === 'pavilion' ? 0.3 : 0.18}
                                fill={spec.accentColor}
                                stroke={spec.frameColor}
                                strokeWidth="0.08"
                              />
                            </g>
                          )
                        ) : null}
                        {b.roofHeight > 0.05 ? (
                          <rect
                            x={b.u0}
                            y={toY(b.z1 + b.roofHeight)}
                            width={w}
                            height={b.roofHeight}
                            fill={spec.roofColor}
                            stroke="#0f172a"
                            strokeWidth="0.1"
                          />
                        ) : null}
                      </>
                    )}
                  </g>
                );
              })}
            </g>

            {/* 04 立面分格与遮阳韵律（立面模式） */}
            {!isSection && spec.shadingStyle !== 'none' ? (
              <g id="04_Shading_立面分格遮阳">
                {proj.blocks.map((b) => {
                  const step = Math.max(0.8, spec.moduleM);
                  if (spec.shadingStyle === 'louver-v' || spec.shadingStyle === 'fin') {
                    const xs: number[] = [];
                    for (let u = b.u0 + step; u < b.u1 - 0.15; u += step) xs.push(u);
                    return (
                      <g key={b.id}>
                        {xs.map((u, idx) => (
                          <line
                            key={idx}
                            x1={u}
                            y1={toY(b.z1)}
                            x2={u}
                            y2={toY(b.z0)}
                            stroke={spec.accentColor}
                            strokeWidth={spec.shadingStyle === 'fin' ? 0.14 : 0.08}
                            strokeOpacity="0.82"
                          />
                        ))}
                      </g>
                    );
                  }
                  return (
                    <g key={b.id}>
                      {proj.levels
                        .filter((lv) => lv.elev > b.z0 && lv.elev <= b.z1 + 0.05)
                        .map((lv) => (
                          <rect
                            key={lv.floor}
                            x={b.u0 - (spec.shadingStyle === 'eave' ? 0.45 : 0.12)}
                            y={toY(lv.elev) - 0.12}
                            width={b.u1 - b.u0 + (spec.shadingStyle === 'eave' ? 0.9 : 0.24)}
                            height={spec.shadingStyle === 'eave' ? 0.28 : 0.16}
                            fill={spec.accentColor}
                            stroke="#334155"
                            strokeWidth="0.04"
                          />
                        ))}
                    </g>
                  );
                })}
              </g>
            ) : null}

            {/* 05 门窗洞口投影（来自第 7 阶段平面图） */}
            <g id="05_Openings_门窗投影">
              {proj.openings.map((op) => {
                const w = op.u1 - op.u0;
                const h = op.z1 - op.z0;
                const yTop = toY(op.z1);
                return (
                  <g key={op.id}>
                    <rect
                      x={op.u0}
                      y={yTop}
                      width={w}
                      height={h}
                      fill={op.kind === 'window' ? spec.glazingColor : spec.accentColor}
                      fillOpacity={op.kind === 'window' ? 0.85 : 0.72}
                      stroke={spec.frameColor}
                      strokeWidth="0.1"
                    />
                    {op.kind === 'window' ? (
                      <line
                        x1={(op.u0 + op.u1) / 2}
                        y1={yTop}
                        x2={(op.u0 + op.u1) / 2}
                        y2={yTop + h}
                        stroke={spec.frameColor}
                        strokeWidth="0.06"
                      />
                    ) : null}
                  </g>
                );
              })}
            </g>

            {/* 06 剖面结构楼板与楼梯折跑 */}
            {isSection ? (
              <g id="06_Section_剖切楼板楼梯">
                {proj.blocks.map((b) =>
                  proj.levels
                    .filter((lv) => lv.elev > b.z0 + 0.1 && lv.elev < b.z1 - 0.1)
                    .map((lv) => (
                      <rect
                        key={`${b.id}_${lv.floor}`}
                        x={b.u0}
                        y={toY(lv.elev)}
                        width={b.u1 - b.u0}
                        height={0.22}
                        fill="url(#elev-section-hatch)"
                        stroke="#0f172a"
                        strokeWidth="0.08"
                      />
                    )),
                )}
                {proj.stairs.map((st) => {
                  const stepH = (st.z1 - st.z0) / Math.max(1, st.flights);
                  return (
                    <g key={st.id}>
                      <rect
                        x={st.u0}
                        y={toY(st.z1)}
                        width={st.u1 - st.u0}
                        height={st.z1 - st.z0}
                        fill="#e2e8f0"
                        fillOpacity="0.45"
                        stroke="#475569"
                        strokeWidth="0.08"
                      />
                      {Array.from({ length: st.flights }).map((_, i) => {
                        const za = st.z0 + i * stepH;
                        const zb = za + stepH;
                        const x1 = i % 2 === 0 ? st.u0 : st.u1;
                        const x2 = i % 2 === 0 ? st.u1 : st.u0;
                        return (
                          <line
                            key={i}
                            x1={x1}
                            y1={toY(za)}
                            x2={x2}
                            y2={toY(zb)}
                            stroke="#0f172a"
                            strokeWidth="0.12"
                          />
                        );
                      })}
                    </g>
                  );
                })}
              </g>
            ) : null}

            {/* 00 室外地坪粗实线 ±0.000 */}
            <g id="00_Ground_地坪">
              <line
                x1={proj.minU - padLeft * 0.85}
                y1={toY(0)}
                x2={proj.maxU + padRight * 0.85}
                y2={toY(0)}
                stroke="#0f172a"
                strokeWidth="0.22"
              />
            </g>
          </svg>
        )}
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
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExportSvg}>
            导出分层 .SVG
          </Button>
          <Button size="sm" variant="secondary" disabled={exporting} onClick={handleExportPng}>
            导出高清图（PNG）
          </Button>
        </div>
        {exportNotice ? <span className="text-[11px] font-medium text-accent">{exportNotice}</span> : null}
      </div>
    </Pane>
  );
}
