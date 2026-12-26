import { useEffect, useMemo, useRef, useState } from 'react';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { Input } from '../../../components/Field.js';
import {
  ELEVATION_VIEW_META,
  FACADE_PRESETS,
  SHADING_STYLE_META,
  buildElevationDxf,
  buildInitialFacadeSpec,
  matchPresetFromStyleLeading,
  projectElevationView,
  type ElevationView,
  type FacadeMaterialSpec,
  type FacadeShadingStyle,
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

const VIEWS: ElevationView[] = ['south', 'north', 'east', 'west', 'section-aa', 'section-bb'];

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

  const viewMeta = ELEVATION_VIEW_META[view];
  const isSection = viewMeta.isSection;

  const updateSpec = (patch: Partial<FacadeMaterialSpec>) => {
    setSpec((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  const applyPreset = (preset: FacadeMaterialSpec) => {
    setSpec({ ...preset });
    setDirty(true);
    setExportNotice(`已切换至「${preset.presetName}」立面与客装材质方案`);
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
    const dxf = buildElevationDxf(proj, spec);
    downloadTextFile(dxf, `${exportStem}-cad-layers.dxf`, 'application/dxf;charset=utf-8');
    setExportNotice(
      `已导出分图层 ${viewMeta.short} .DXF（含 A-ELEV-OUTLINE / A-ELEV-OPEN / A-ELEV-LEVEL / A-ELEV-GRID）`,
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
      await exportSvgElementToPng(
        el,
        `${exportStem}-hd.png`,
        `${viewMeta.label} · 总高 ${proj.maxHeightM.toFixed(2)}m · 面宽 ${proj.spanM.toFixed(1)}m · ${spec.presetName} · 窗墙比 ${proj.wwrPct}%`,
      );
      setExportNotice(`已导出 2400×1600 白底 ${viewMeta.short} 高清图（PNG）`);
    } catch (e) {
      setExportNotice(e instanceof Error ? e.message : '高清图导出失败');
    } finally {
      setExporting(false);
    }
  };

  // SVG 坐标系：水平为 u，竖直向上为 z，映射到 SVG y = topZ - z
  const padLeft = Math.max(5.5, proj.spanM * 0.22);
  const padRight = Math.max(3.0, proj.spanM * 0.12);
  const padTop = Math.max(2.6, proj.maxHeightM * 0.16);
  const padBottom = 3.2;
  const vbX = proj.minU - padLeft;
  const vbW = proj.spanM + padLeft + padRight;
  const topZ = proj.maxHeightM + padTop;
  const vbH = topZ + padBottom;
  const toY = (z: number) => topZ - z;

  const wwrDelta = Math.round((proj.wwrPct - spec.targetWwrPct) * 10) / 10;

  return (
    <Pane
      role="primary"
      eyebrow="ELEVATION, SECTION & MATERIAL STUDIO · 立面 / 剖面联动与建筑客装材质控制"
      title={`${viewMeta.label}（总高 ${proj.maxHeightM.toFixed(2)} m · 面宽 ${proj.spanM.toFixed(1)} m）`}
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
      {/* 1. 视角切换条 + 关键技术指标 */}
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
      </div>

      {/* 2. 分层立面 / 剖面建筑制图视口 */}
      <div className="overflow-hidden rounded-xl border border-line bg-white">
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
                  {/* GB/T 50104 标高倒三角 */}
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
            {/* 屋顶总高标高线 */}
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

          {/* 03 立面/剖面建筑体块 */}
          <g id="03_Massing_立面体块">
            {proj.blocks.map((b) => {
              const w = b.u1 - b.u0;
              const h = b.z1 - b.z0;
              const yTop = toY(b.z1);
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
                  ) : b.roofHeight > 0.05 ? (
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
                // 水平百叶 / 深挑檐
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
      </div>

      {/* 3. 建筑立面与客装室内主材控制板 */}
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
      </div>

      {/* 4. 立面 / 剖面图纸导出栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2/45 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-ink">立面/剖面直接导出：</span>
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
