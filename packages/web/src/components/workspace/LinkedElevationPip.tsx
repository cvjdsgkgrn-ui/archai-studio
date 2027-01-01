import { useMemo, useState } from 'react';
import {
  ELEVATION_VIEW_META,
  buildInitialFacadeSpec,
  projectElevationView,
  type ElevationProjection,
} from '../../lib/facade-elevation.js';
import {
  GB_DEFAULT_CUT_OFFSET_M,
  type FloorPlanModel,
} from '../../lib/floor-plan-model.js';
import { navigate, projectPath } from '../../lib/router.js';
import {
  patchSpatialSync,
  useSpatialSync,
  type SpatialCardinalDir,
} from '../../lib/spatial-sync.js';
import type { Massing, MassingBlock, Project, StyleRecord } from '../../lib/types.js';

export interface LinkedElevationPipProps {
  projectId: number;
  stage: string;
  project: Project | undefined;
  latestMassing: Massing | null;
  latestStyle: StyleRecord | null;
  floorPlan: FloorPlanModel | null;
  /** 布局模式：'rail' 嵌入左侧共享轨道（正常文档流）；'floating' 独立悬浮于右下角。默认 'floating'。 */
  layout?: 'rail' | 'floating';
  /** 仅当 localStorage 未写入偏好时生效，默认 false。 */
  defaultMinimized?: boolean;
}

const STORAGE_KEY = 'archai:pip:elev';

const DIR_OPTIONS: readonly { key: SpatialCardinalDir; label: string }[] = [
  { key: 'south', label: '南' },
  { key: 'north', label: '北' },
  { key: 'east', label: '东' },
  { key: 'west', label: '西' },
];

function readMinimizedPreference(): boolean | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === '1') return true;
    if (raw === '0') return false;
    return null;
  } catch {
    return null;
  }
}

function writeMinimized(minimized: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, minimized ? '1' : '0');
  } catch {
    /* 隐私模式下忽略存储失败 */
  }
}

const COS30 = 0.8660254;
const SIN30 = 0.5;

function isoProject(x: number, y: number, z: number): { x: number; y: number } {
  return {
    x: (x - y) * COS30,
    y: (x + y) * SIN30 - z,
  };
}

function ptsToAttr(pts: { x: number; y: number }[]): string {
  return pts.map((p) => `${Math.round(p.x * 10) / 10},${Math.round(p.y * 10) / 10}`).join(' ');
}

function renderElevationSvg(
  proj: ElevationProjection,
  compact: boolean,
  selectedBlockId: string | null,
) {
  const svgW = 220;
  const leftPad = 24;
  const rightPad = 14;
  const topPad = 16;
  const groundY = 100;
  const usableW = svgW - leftPad - rightPad;
  const usableH = groundY - topPad;

  const uSpan = Math.max(4, proj.maxU - proj.minU);
  const hSpan = Math.max(4.5, proj.maxHeightM);
  const scale = Math.min(usableW / uSpan, usableH / hSpan);
  const offsetX = leftPad + (usableW - uSpan * scale) / 2;

  const sx = (u: number) => Math.round((offsetX + (u - proj.minU) * scale) * 10) / 10;
  const sy = (z: number) => Math.round((groundY - z * scale) * 10) / 10;

  const openingsToDraw = proj.openings.length > 0 ? proj.openings : proj.suggestedOpenings;
  const topLineY = sy(proj.maxHeightM);

  return (
    <svg
      viewBox="0 0 220 118"
      className={`block ${compact ? 'h-[88px]' : 'h-[118px]'} w-full`}
      role="img"
      aria-label={`${ELEVATION_VIEW_META[proj.view].short}实时投影，最高 +${proj.maxHeightM.toFixed(1)}m`}
    >
      {/* 标高参考虚线 */}
      <g stroke="var(--color-line)" strokeWidth={0.55} strokeDasharray="2 2" opacity={0.8}>
        {proj.levels.slice(1, 5).map((lv) => {
          const ly = sy(lv.elev);
          if (ly < topPad - 2 || ly > groundY - 4) return null;
          return <line key={lv.floor} x1={leftPad - 4} y1={ly} x2={svgW - rightPad + 4} y2={ly} />;
        })}
      </g>

      {/* 左侧最高标高刻度（地平 ±0.00 已由底注统一标注，避免与地平线重叠） */}
      <g fill="var(--color-faint)" fontSize={7}>
        <text x={4} y={Math.max(11, topLineY + 3)} className="num">
          +{proj.maxHeightM.toFixed(0)}
        </text>
      </g>

      {/* 投影体块轮廓（按 depthOrder 从后往前绘制） */}
      {proj.blocks.map((b, idx) => {
        const isFront = idx === proj.blocks.length - 1;
        const isSelected = Boolean(selectedBlockId && b.id === selectedBlockId);
        const fill = isFront
          ? 'var(--color-surface)'
          : idx % 2 === 0
            ? 'var(--color-terracotta-soft, var(--color-danger-soft))'
            : 'var(--color-success-soft)';
        const stroke = isSelected
          ? 'var(--color-accent)'
          : isFront
            ? 'var(--color-ink)'
            : 'var(--color-line-strong)';
        const strokeW = isSelected ? 1.8 : isFront ? 1.05 : 0.85;

        const x0 = sx(b.u0);
        const x1 = sx(b.u1);
        const yTop = sy(b.z1);
        const yBot = sy(b.z0);
        const w = Math.max(2, x1 - x0);
        const h = Math.max(2, yBot - yTop);
        const yRoof = sy(b.z1 + b.roofHeight);

        return (
          <g key={b.id} data-elev-block={b.id} data-selected={isSelected ? 'true' : undefined}>
            {b.steppedTiers && b.steppedTiers.length > 0 ? (
              b.steppedTiers.map((tier, tIdx) => {
                const tx0 = sx(tier.u0);
                const tx1 = sx(tier.u1);
                const ty1 = sy(tier.z1);
                const ty0 = sy(tier.z0);
                return (
                  <rect
                    key={`${b.id}-t${tIdx}`}
                    x={tx0}
                    y={ty1}
                    width={Math.max(2, tx1 - tx0)}
                    height={Math.max(1.5, ty0 - ty1)}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={strokeW}
                  />
                );
              })
            ) : (
              <rect
                x={x0}
                y={yTop}
                width={w}
                height={h}
                fill={fill}
                stroke={stroke}
                strokeWidth={strokeW}
              />
            )}

            {/* 屋顶 / 女儿墙轮廓 */}
            {b.roofType === 'flat' ? (
              <rect
                x={x0}
                y={yRoof}
                width={w}
                height={Math.max(1, yTop - yRoof)}
                fill="var(--color-surface-2)"
                stroke={stroke}
                strokeWidth={0.75}
              />
            ) : b.roofType === 'shed' ? (
              <polygon
                points={`${x0},${yTop} ${x1},${yRoof} ${x1},${yTop}`}
                fill="var(--color-terracotta-soft, var(--color-surface-2))"
                stroke={stroke}
                strokeWidth={0.9}
              />
            ) : (
              <polygon
                points={`${x0},${yTop} ${(x0 + x1) / 2},${yRoof} ${x1},${yTop}`}
                fill="var(--color-terracotta-soft, var(--color-surface-2))"
                stroke={stroke}
                strokeWidth={0.9}
              />
            )}

            {/* 楼板线 */}
            {b.floorElevs.map((ev, fi) => {
              const fy = sy(ev);
              return (
                <line
                  key={`${b.id}-fl-${fi}`}
                  x1={x0 + 0.5}
                  y1={fy}
                  x2={x1 - 0.5}
                  y2={fy}
                  stroke="var(--color-line-strong)"
                  strokeWidth={0.65}
                  opacity={0.8}
                />
              );
            })}
          </g>
        );
      })}

      {/* 出屋面楼梯间塔楼 */}
      {proj.roofBulkheads.map((bh) => {
        const bx0 = sx(bh.u0);
        const bx1 = sx(bh.u1);
        const by1 = sy(bh.z1);
        const by0 = sy(bh.z0);
        return (
          <rect
            key={bh.id}
            x={bx0}
            y={by1}
            width={Math.max(2, bx1 - bx0)}
            height={Math.max(1.5, by0 - by1)}
            fill="var(--color-surface-2)"
            stroke="var(--color-line-strong)"
            strokeWidth={0.8}
          />
        );
      })}

      {/* 实测 / 参数化门窗洞口 */}
      <g data-role="elev-openings">
        {openingsToDraw.slice(0, 80).map((op) => {
          const ox0 = sx(op.u0);
          const ox1 = sx(op.u1);
          const oy1 = sy(op.z1);
          const oy0 = sy(op.z0);
          const ow = Math.max(1.2, ox1 - ox0);
          const oh = Math.max(1.2, oy0 - oy1);
          const isDoor = op.kind === 'door';
          return (
            <rect
              key={op.id}
              x={ox0}
              y={oy1}
              width={ow}
              height={oh}
              fill={
                isDoor
                  ? 'var(--color-terracotta-soft, var(--color-danger-soft))'
                  : 'var(--color-success-soft)'
              }
              stroke={
                isDoor
                  ? 'var(--color-terracotta, var(--color-danger))'
                  : 'var(--color-line-strong)'
              }
              strokeWidth={0.55}
            />
          );
        })}
      </g>

      {/* 顶部限高标注 */}
      <g>
        <line
          x1={leftPad - 2}
          y1={topLineY}
          x2={svgW - rightPad + 2}
          y2={topLineY}
          stroke="var(--color-terracotta, var(--color-danger))"
          strokeWidth={0.75}
          strokeDasharray="3 2"
          opacity={0.85}
        />
        <text
          x={svgW - rightPad + 4}
          y={Math.max(10, topLineY - 2)}
          textAnchor="end"
          fontSize={8}
          fontWeight={600}
          fill="var(--color-terracotta, var(--color-ink))"
          className="num"
        >
          +{proj.maxHeightM.toFixed(1)}m
        </text>
      </g>

      {/* 地平基准线 ±0.00 */}
      <line
        x1={leftPad - 4}
        y1={groundY}
        x2={svgW - rightPad + 4}
        y2={groundY}
        stroke="var(--color-ink)"
        strokeWidth={1.3}
        data-role="ground-datum-line"
      />
      <text
        x={leftPad}
        y={112}
        fontSize={7.5}
        fill="var(--color-muted)"
        className="num"
      >
        ±0.00 · 跨度 {proj.spanM.toFixed(0)}m
      </text>
    </svg>
  );
}

interface IsoBoxFaces {
  id: string;
  order: number;
  lowerFaces: { left: string; right: string; top: string } | null;
  upperWire: {
    top: string;
    pillars: { x1: number; y1: number; x2: number; y2: number }[];
  } | null;
  cutFace: string | null;
}

function renderSectionIsoSvg(
  massing: Massing | null,
  cutOffsetM: number,
  compact: boolean,
  selectedBlockId: string | null,
) {
  const rawBlocks: MassingBlock[] =
    massing && massing.blocks.length > 0
      ? massing.blocks
      : [
          {
            id: 'iso_fallback',
            label: '示意体块',
            mW: 24,
            mD: 16,
            ox: 0,
            oy: 0,
            layers: 3,
            floorH: 4.0,
            heights: [4, 4, 4],
            mH: 12,
            baseElev: 0,
            color: '#cbd8ec',
            note: '',
          },
        ];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const b of rawBlocks) {
    minX = Math.min(minX, b.ox);
    maxX = Math.max(maxX, b.ox + b.mW);
    minY = Math.min(minY, b.oy);
    maxY = Math.max(maxY, b.oy + b.mD);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const planePad = Math.max(2, Math.min(5, Math.max(maxX - minX, maxY - minY) * 0.12));

  // 水平剖切标高：取首层楼面 + cutOffsetM，确保在体块高度区间内清晰可见
  const minBase = Math.min(...rawBlocks.map((b) => Number(b.baseElev) || 0));
  const cutZ = minBase + Math.max(0.4, cutOffsetM);

  // 采集所有投影角点以计算精确缩放
  const allIso: { x: number; y: number }[] = [];
  const planeWorld: [number, number][] = [
    [minX - planePad, minY - planePad],
    [maxX + planePad, minY - planePad],
    [maxX + planePad, maxY + planePad],
    [minX - planePad, maxY + planePad],
  ];
  for (const [px, py] of planeWorld) {
    allIso.push(isoProject(px - cx, py - cy, cutZ));
    allIso.push(isoProject(px - cx, py - cy, minBase));
  }
  for (const b of rawBlocks) {
    const z0 = Number(b.baseElev) || 0;
    const z1 = z0 + Math.max(2, Number(b.mH) || 4);
    for (const wx of [b.ox, b.ox + b.mW]) {
      for (const wy of [b.oy, b.oy + b.mD]) {
        allIso.push(isoProject(wx - cx, wy - cy, z0));
        allIso.push(isoProject(wx - cx, wy - cy, z1));
      }
    }
  }

  let isoMinX = Infinity;
  let isoMaxX = -Infinity;
  let isoMinY = Infinity;
  let isoMaxY = -Infinity;
  for (const p of allIso) {
    if (p.x < isoMinX) isoMinX = p.x;
    if (p.x > isoMaxX) isoMaxX = p.x;
    if (p.y < isoMinY) isoMinY = p.y;
    if (p.y > isoMaxY) isoMaxY = p.y;
  }

  const svgW = 220;
  const svgH = 118;
  const padX = 16;
  const padY = 14;
  const innerW = svgW - padX * 2;
  const innerH = svgH - padY * 2;
  const spanX = Math.max(1, isoMaxX - isoMinX);
  const spanY = Math.max(1, isoMaxY - isoMinY);
  const scale = Math.min(innerW / spanX, innerH / spanY);
  const offX = padX + (innerW - spanX * scale) / 2;
  const offY = padY + (innerH - spanY * scale) / 2;

  const projPt = (x: number, y: number, z: number) => {
    const p = isoProject(x - cx, y - cy, z);
    return {
      x: offX + (p.x - isoMinX) * scale,
      y: offY + (p.y - isoMinY) * scale,
    };
  };

  const groundPlanePts = ptsToAttr(planeWorld.map(([px, py]) => projPt(px, py, minBase)));
  const cutPlanePts = ptsToAttr(planeWorld.map(([px, py]) => projPt(px, py, cutZ)));

  const boxes: IsoBoxFaces[] = rawBlocks
    .map((b) => {
      const x0 = b.ox;
      const x1 = b.ox + b.mW;
      const y0 = b.oy;
      const y1 = b.oy + b.mD;
      const z0 = Number(b.baseElev) || 0;
      const z1 = z0 + Math.max(2, Number(b.mH) || 4);
      const isCut = cutZ > z0 + 0.05 && cutZ < z1 - 0.05;
      const solidTop = isCut ? cutZ : z1;

      const buildSolid = (za: number, zb: number) => {
        const b10 = projPt(x1, y0, za);
        const b11 = projPt(x1, y1, za);
        const b01 = projPt(x0, y1, za);
        const t00 = projPt(x0, y0, zb);
        const t10 = projPt(x1, y0, zb);
        const t11 = projPt(x1, y1, zb);
        const t01 = projPt(x0, y1, zb);
        return {
          left: ptsToAttr([b01, b11, t11, t01]),
          right: ptsToAttr([b10, b11, t11, t10]),
          top: ptsToAttr([t00, t10, t11, t01]),
        };
      };

      const solid = buildSolid(z0, solidTop);

      let upperWire: IsoBoxFaces['upperWire'] = null;
      let cutFace: string | null = null;
      if (isCut) {
        const c00 = projPt(x0, y0, cutZ);
        const c10 = projPt(x1, y0, cutZ);
        const c11 = projPt(x1, y1, cutZ);
        const c01 = projPt(x0, y1, cutZ);
        const u00 = projPt(x0, y0, z1);
        const u10 = projPt(x1, y0, z1);
        const u11 = projPt(x1, y1, z1);
        const u01 = projPt(x0, y1, z1);
        cutFace = ptsToAttr([c00, c10, c11, c01]);
        upperWire = {
          top: ptsToAttr([u00, u10, u11, u01]),
          pillars: [
            { x1: c00.x, y1: c00.y, x2: u00.x, y2: u00.y },
            { x1: c10.x, y1: c10.y, x2: u10.x, y2: u10.y },
            { x1: c11.x, y1: c11.y, x2: u11.x, y2: u11.y },
            { x1: c01.x, y1: c01.y, x2: u01.x, y2: u01.y },
          ],
        };
      }

      return {
        id: b.id,
        order: x0 + b.mW / 2 + (y0 + b.mD / 2),
        lowerFaces: { left: solid.left, right: solid.right, top: solid.top },
        upperWire,
        cutFace,
      };
    })
    .sort((a, b) => a.order - b.order);

  return (
    <svg
      viewBox="0 0 220 118"
      className={`block ${compact ? 'h-[88px]' : 'h-[118px]'} w-full`}
      role="img"
      aria-label={`3D 水平剖切联动模型，剖切面 +${cutOffsetM.toFixed(2)}m`}
    >
      {/* 基底投影面 */}
      <polygon
        points={groundPlanePts}
        fill="var(--color-surface)"
        fillOpacity={0.55}
        stroke="var(--color-line)"
        strokeWidth={0.75}
      />

      {/* 体块下半段实心轴测 */}
      {boxes.map((box) => {
        const isSelected = Boolean(selectedBlockId && box.id === selectedBlockId);
        const stroke = isSelected ? 'var(--color-accent)' : 'var(--color-ink)';
        const strokeW = isSelected ? 1.8 : 0.9;
        return (
          <g
            key={`lower-${box.id}`}
            data-iso-block={box.id}
            data-selected={isSelected ? 'true' : undefined}
          >
            {box.lowerFaces && (
              <>
                <polygon
                  points={box.lowerFaces.left}
                  fill="var(--color-surface)"
                  stroke={stroke}
                  strokeWidth={strokeW}
                />
                <polygon
                  points={box.lowerFaces.right}
                  fill="var(--color-surface-2)"
                  stroke={stroke}
                  strokeWidth={strokeW}
                />
                <polygon
                  points={box.lowerFaces.top}
                  fill="var(--color-accent-soft)"
                  stroke={stroke}
                  strokeWidth={isSelected ? 1.6 : 0.85}
                />
              </>
            )}
          </g>
        );
      })}

      {/* 水平剖切高亮平面 */}
      <polygon
        points={cutPlanePts}
        fill="var(--color-terracotta-soft, var(--color-danger-soft))"
        fillOpacity={0.42}
        stroke="var(--color-terracotta, var(--color-danger))"
        strokeWidth={1}
        strokeDasharray="3.5 2"
        data-role="section-cut-plane"
      />

      {/* 被剖切体块的实心剖口与上半段虚线线框 */}
      {boxes.map((box) => (
        <g key={`cut-${box.id}`}>
          {box.cutFace && (
            <polygon
              points={box.cutFace}
              fill="var(--color-terracotta-soft, var(--color-danger-soft))"
              fillOpacity={0.85}
              stroke="var(--color-terracotta, var(--color-danger))"
              strokeWidth={1.4}
              data-role="section-cut-face"
            />
          )}
          {box.upperWire && (
            <g
              stroke="var(--color-line-strong)"
              strokeWidth={0.75}
              strokeDasharray="2 2"
              opacity={0.75}
            >
              {box.upperWire.pillars.map((p, idx) => (
                <line
                  key={`${box.id}-p${idx}`}
                  x1={Math.round(p.x1 * 10) / 10}
                  y1={Math.round(p.y1 * 10) / 10}
                  x2={Math.round(p.x2 * 10) / 10}
                  y2={Math.round(p.y2 * 10) / 10}
                />
              ))}
              <polygon points={box.upperWire.top} fill="none" />
            </g>
          )}
        </g>
      ))}

      {/* 剖切标高角标 */}
      <text
        x={210}
        y={14}
        textAnchor="end"
        fontSize={8}
        fontWeight={600}
        fill="var(--color-terracotta, var(--color-danger))"
        className="num"
      >
        CUT +{cutOffsetM.toFixed(2)}m
      </text>
    </svg>
  );
}

/**
 * 右下角浮动联动小窗：
 * - 常规阶段（site / zoning / massing 等）：「南/北/东/西立面实时联动」，消费确定性 `projectElevationView`；
 * - 平面深化阶段（deepen）：自动变形为「3D 剖切实时联动」轴测剖切缩略模型；
 * - 风格五立面阶段（style）：自动隐藏，避免与全屏立面工作台重复。
 */
export function LinkedElevationPip({
  projectId,
  stage,
  project,
  latestMassing,
  latestStyle,
  floorPlan,
  layout = 'floating',
  defaultMinimized = false,
}: LinkedElevationPipProps) {
  const [storedMinimized, setStoredMinimized] = useState<boolean | null>(() =>
    readMinimizedPreference(),
  );
  const sync = useSpatialSync(projectId);
  const dir = sync.elevationDir;
  const minimized = storedMinimized ?? defaultMinimized;
  const isRail = layout === 'rail';

  const isDeepen = stage === 'deepen';

  const spec = useMemo(
    () => buildInitialFacadeSpec(project, latestStyle),
    [project, latestStyle],
  );

  const projection = useMemo(
    () => projectElevationView(latestMassing, floorPlan, dir, spec),
    [latestMassing, floorPlan, dir, spec],
  );

  // 风格立面阶段已在主视图呈现完整五立面，自动隐藏小窗
  if (stage === 'style') {
    return null;
  }

  const cutOffsetM = sync.liveCutOffsetM ?? floorPlan?.cutOffsetM ?? GB_DEFAULT_CUT_OFFSET_M;
  const dirShortLabel = ELEVATION_VIEW_META[dir].short;

  const toggleMinimized = (next: boolean) => {
    setStoredMinimized(next);
    writeMinimized(next);
  };

  if (minimized) {
    if (isRail) {
      return (
        <div className="w-full shrink-0">
          <button
            type="button"
            onClick={() => toggleMinimized(false)}
            aria-label={isDeepen ? '展开 3D 剖切联动' : '展开立面联动'}
            className="flex w-full items-center justify-between gap-1.5 rounded-xl border border-line bg-surface/95 px-2.5 py-1.5 text-[11px] font-medium text-ink shadow-card backdrop-blur transition-colors hover:bg-surface-2"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: isDeepen
                    ? 'var(--color-terracotta, var(--color-danger))'
                    : 'var(--color-success)',
                }}
                aria-hidden="true"
              />
              <span className="truncate">{isDeepen ? '3D 剖切联动' : '立面联动'}</span>
            </span>
            <span className="shrink-0 text-muted" aria-hidden="true">
              ↗
            </span>
          </button>
        </div>
      );
    }

    return (
      <div className="fixed bottom-3.5 right-4 z-20 hidden xl:block">
        <button
          type="button"
          onClick={() => toggleMinimized(false)}
          aria-label={isDeepen ? '展开 3D 剖切联动' : '展开立面联动'}
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/95 px-3 py-1.5 text-[11px] font-medium text-ink shadow-card backdrop-blur transition-colors hover:bg-surface-2"
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor: isDeepen
                ? 'var(--color-terracotta, var(--color-danger))'
                : 'var(--color-success)',
            }}
            aria-hidden="true"
          />
          <span>{isDeepen ? '3D 剖切联动 ↗' : '立面联动 ↗'}</span>
        </button>
      </div>
    );
  }

  const btnSizeCls = isRail ? 'h-4 w-4' : 'h-5 w-5';

  return (
    <aside
      aria-label={isDeepen ? '3D 剖切实时联动' : `${dirShortLabel}实时联动`}
      className={
        isRail
          ? 'w-full shrink-0 rounded-2xl border border-line bg-surface/95 p-2 shadow-card backdrop-blur'
          : 'fixed bottom-3.5 right-4 z-20 hidden w-[252px] rounded-2xl border border-line bg-surface/95 p-2.5 shadow-card backdrop-blur xl:block'
      }
    >
      {/* 标题栏 */}
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{
              backgroundColor: isDeepen
                ? 'var(--color-terracotta, var(--color-danger))'
                : 'var(--color-success)',
            }}
            aria-hidden="true"
          />
          <span className="truncate text-[11px] font-semibold text-ink">
            {isDeepen ? '3D 剖切实时联动' : `${dirShortLabel}实时联动`}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <span className="num text-[10px] text-muted">
            {isDeepen ? `+${cutOffsetM.toFixed(2)}m 剖面` : `+${projection.maxHeightM.toFixed(1)}m`}
          </span>
          <button
            type="button"
            onClick={() => toggleMinimized(true)}
            aria-label={isDeepen ? '收起 3D 剖切联动' : '收起立面联动'}
            title="收起"
            className={`flex ${btnSizeCls} items-center justify-center rounded-md text-xs text-muted transition-colors hover:bg-surface-2 hover:text-ink`}
          >
            −
          </button>
          <button
            type="button"
            onClick={() =>
              navigate({ name: 'project', projectId, stage: isDeepen ? 'massing' : 'style' })
            }
            aria-label={isDeepen ? '切回三维体块' : '放大到风格五立面'}
            title={isDeepen ? '切回三维体块' : '进入风格五立面'}
            className={`flex ${btnSizeCls} items-center justify-center rounded-md text-xs text-muted transition-colors hover:bg-surface-2 hover:text-ink`}
          >
            ↗
          </button>
        </div>
      </div>

      {/* 实时 SVG 缩略视口 */}
      <div className="overflow-hidden rounded-xl border border-line bg-surface-2">
        {isDeepen
          ? renderSectionIsoSvg(latestMassing, cutOffsetM, isRail, sync.selectedBlockId)
          : renderElevationSvg(projection, isRail, sync.selectedBlockId)}
      </div>

      {/* 底栏 */}
      <div className={`${isRail ? 'mt-1.5' : 'mt-2'} flex items-center justify-between gap-1`}>
        {isDeepen ? (
          <>
            <div className="flex items-center gap-0.5" role="group" aria-label="快捷剖切高度">
              {[1.2, 1.5, 1.8].map((preset) => {
                const active = Math.abs(cutOffsetM - preset) < 0.02;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-label={`剖切高度 +${preset}m`}
                    aria-pressed={active}
                    onClick={() => patchSpatialSync(projectId, { liveCutOffsetM: preset })}
                    className={`num rounded-md ${isRail ? 'px-1' : 'px-1.5'} py-0.5 text-[10px] transition-colors ${
                      active
                        ? 'bg-accent font-semibold text-surface'
                        : 'text-muted hover:bg-surface-2 hover:text-ink'
                    }`}
                  >
                    +{preset}
                  </button>
                );
              })}
            </div>
            <a
              href={projectPath(projectId, 'massing')}
              className="whitespace-nowrap text-[10px] font-medium text-muted transition-colors hover:text-ink"
            >
              切回三维体块 ↗
            </a>
          </>
        ) : (
          <>
            <div className="flex items-center gap-0.5" role="group" aria-label="立面方向切换">
              {DIR_OPTIONS.map((opt) => {
                const active = dir === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => patchSpatialSync(projectId, { elevationDir: opt.key })}
                    className={`rounded-md ${isRail ? 'px-1' : 'px-1.5'} py-0.5 text-[10px] transition-colors ${
                      active
                        ? 'bg-accent font-semibold text-surface'
                        : 'text-muted hover:bg-surface-2 hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <a
              href={projectPath(projectId, 'style')}
              className="whitespace-nowrap text-[10px] font-medium text-muted transition-colors hover:text-ink"
            >
              风格立面 ↗
            </a>
          </>
        )}
      </div>
    </aside>
  );
}
