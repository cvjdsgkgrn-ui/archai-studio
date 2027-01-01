// 五立面（四向立面 + 屋顶平面）与建筑剖面高精度施工/汇报级 SVG 绘图组件
// - 建筑材质纹理（清水混凝土板缝/暖白肌理/干挂石材/红砖错缝/金属蜂窝板）
// - 45° 建筑光影阴影、退台层次与露台玻璃护栏、女儿墙双线压顶、勒脚基座、层间腰线、分格变形缝与雨水管
// - 细致门窗（进深暗背/上亮子横梃/多竖梃/平开虚线符号/窗楣/窗台滴水线/玻璃高光/拉杆雨棚踏步）
// - 施工级剖面（实心剖切外墙/结构楼板+下挂梁/吊顶虚线/屋面保温层/基础垫层/锯齿踏步楼梯+栏杆/室内标高）
// - 尺度配景（极简线稿人物与乔木）+ 右侧 5 条构造材质引出标注 + 双排尺寸链 + 图签
import type { RefObject } from 'react';
import {
  ELEVATION_VIEW_META,
  type ElevationProjection,
  type FacadeMaterialSpec,
  type RoofPlanProjection,
} from '../../../lib/facade-elevation.js';

export interface FacadeElevationSvgProps {
  svgRef: RefObject<SVGSVGElement | null>;
  proj: ElevationProjection;
  roofProj: RoofPlanProjection;
  spec: FacadeMaterialSpec;
  showShadows: boolean;
  showEntourage: boolean;
  showSuggestedOpenings: boolean;
  showCallouts?: boolean;
  className?: string;
}

function wallPatternId(presetId: string): string {
  switch (presetId) {
    case 'modern-minimal':
      return 'url(#mat-concrete)';
    case 'regional-courtyard':
      return 'url(#mat-plaster)';
    case 'eco-timber':
      return 'url(#mat-stone)';
    case 'industrial-loft':
      return 'url(#mat-brick)';
    case 'parametric-tech':
      return 'url(#mat-metal)';
    default:
      return 'url(#mat-concrete)';
  }
}

/** 极简建筑立面线稿人物（身高 ~1.72m）。 */
function EntouragePerson({ x, groundY, scale = 1 }: { x: number; groundY: number; scale?: number }) {
  const h = 1.72 * scale;
  const r = 0.12 * scale;
  const headY = groundY - h + r;
  return (
    <g transform={`translate(${x}, 0)`} fill="#334155" fillOpacity="0.82" stroke="none">
      <circle cx="0" cy={headY} r={r} />
      <path
        d={`M ${-0.17 * scale} ${groundY - h * 0.78} Q 0 ${groundY - h * 0.82} ${0.17 * scale} ${groundY - h * 0.78} L ${0.2 * scale} ${groundY - h * 0.42} L ${0.1 * scale} ${groundY - h * 0.42} L ${0.12 * scale} ${groundY} L ${0.03 * scale} ${groundY} L 0 ${groundY - h * 0.34} L ${-0.03 * scale} ${groundY} L ${-0.12 * scale} ${groundY} L ${-0.1 * scale} ${groundY - h * 0.42} L ${-0.2 * scale} ${groundY - h * 0.42} Z`}
      />
    </g>
  );
}

/** 极简建筑立面配景乔木（半透明线条，不抢建筑主体）。 */
function EntourageTree({ x, groundY, height = 6.2 }: { x: number; groundY: number; height?: number }) {
  const trunkH = height * 0.34;
  const rX = height * 0.28;
  const rY = height * 0.34;
  const cy = groundY - trunkH - rY * 0.82;
  return (
    <g opacity="0.56" pointerEvents="none">
      <ellipse cx={x} cy={cy} rx={rX} ry={rY} fill="#cbd5e1" fillOpacity="0.3" stroke="#64748b" strokeWidth="0.065" />
      <ellipse
        cx={x - rX * 0.32}
        cy={cy + rY * 0.16}
        rx={rX * 0.56}
        ry={rY * 0.54}
        fill="none"
        stroke="#64748b"
        strokeWidth="0.045"
        strokeDasharray="0.24 0.18"
      />
      <line x1={x} y1={groundY} x2={x} y2={groundY - trunkH - rY * 0.65} stroke="#475569" strokeWidth="0.11" />
      <line x1={x} y1={groundY - trunkH * 0.72} x2={x - rX * 0.35} y2={groundY - trunkH - rY * 0.2} stroke="#475569" strokeWidth="0.055" />
      <line x1={x} y1={groundY - trunkH * 0.85} x2={x + rX * 0.32} y2={groundY - trunkH - rY * 0.12} stroke="#475569" strokeWidth="0.055" />
    </g>
  );
}

/** 渲染单扇高精度立面门窗（室内进深暗背/窗楣/内扇/上亮子/竖梃/开启线/滴水窗台/拉杆雨棚踏步）。 */
function DetailedOpening({
  op,
  toY,
  spec,
  showShadows,
}: {
  op: ElevationProjection['openings'][number];
  toY: (z: number) => number;
  spec: FacadeMaterialSpec;
  showShadows: boolean;
}) {
  const w = op.u1 - op.u0;
  const h = op.z1 - op.z0;
  const yTop = toY(op.z1);
  const yBot = toY(op.z0);
  const frameT = Math.min(0.09, Math.max(0.05, Math.min(w, h) * 0.045));
  const isSuggested = Boolean(op.isSuggested);
  const isDoor = op.kind === 'door';
  const isTallGlazing = !isDoor && (op.rawKind === 'french-window' || h >= 2.2) && op.z0 <= 0.6;
  const mullions = w >= 3.2 ? 3 : w >= 2.1 ? 2 : w >= 1.1 ? 1 : 0;
  const paneCount = mullions + 1;
  const hasTransom = h >= 1.65;
  const transomY = yTop + (hasTransom ? Math.min(0.55, h * 0.24) : 0);

  return (
    <g opacity={isSuggested ? 0.96 : 1}>
      {/* 洞口外侧退凹投影 */}
      {showShadows ? (
        <rect x={op.u0 - 0.07} y={yTop - 0.05} width={w + 0.14} height={h + 0.09} fill="#0f172a" fillOpacity="0.11" />
      ) : null}

      {/* 外窗楣线脚（常规窗与落地窗） */}
      {!isDoor ? (
        <rect x={op.u0 - 0.08} y={yTop - 0.1} width={w + 0.16} height={0.1} fill={spec.accentColor} fillOpacity="0.55" stroke={spec.frameColor} strokeWidth="0.035" />
      ) : null}

      {/* 外窗框 / 门套 */}
      <rect
        x={op.u0}
        y={yTop}
        width={w}
        height={h}
        fill={isDoor ? '#334155' : 'url(#elev-glass-grad)'}
        stroke={spec.frameColor}
        strokeWidth={isDoor ? 0.11 : 0.085}
      />

      {/* 玻璃后室内进深暗顶带 + 百叶帘纹理 + 斜向高光 */}
      {!isDoor ? (
        <>
          <rect x={op.u0 + frameT} y={yTop + frameT} width={Math.max(0.05, w - frameT * 2)} height={Math.min(0.45, h * 0.22)} fill="#0f172a" fillOpacity="0.18" />
          <line
            x1={op.u0 + frameT}
            y1={yTop + frameT + Math.min(0.32, h * 0.16)}
            x2={op.u1 - frameT}
            y2={yTop + frameT + Math.min(0.32, h * 0.16)}
            stroke="#334155"
            strokeOpacity="0.28"
            strokeWidth="0.03"
            strokeDasharray="0.18 0.1"
          />
          {showShadows ? (
            <>
              <rect x={op.u0 + frameT} y={yTop + frameT} width={w - frameT * 2} height={Math.min(0.24, h * 0.14)} fill="#0f172a" fillOpacity="0.14" />
              <rect x={op.u0 + frameT} y={yTop + frameT} width={Math.min(0.16, w * 0.08)} height={h - frameT * 2} fill="#0f172a" fillOpacity="0.12" />
            </>
          ) : null}
          <polygon
            points={`${op.u0 + w * 0.16},${yBot - frameT} ${op.u0 + w * 0.34},${yBot - frameT} ${op.u0 + w * 0.56},${yTop + frameT} ${op.u0 + w * 0.42},${yTop + frameT}`}
            fill="#ffffff"
            fillOpacity="0.34"
          />
          <polygon
            points={`${op.u0 + w * 0.6},${yBot - frameT} ${op.u0 + w * 0.68},${yBot - frameT} ${op.u0 + w * 0.86},${yTop + frameT} ${op.u0 + w * 0.8},${yTop + frameT}`}
            fill="#ffffff"
            fillOpacity="0.22"
          />
        </>
      ) : null}

      {/* 内框线 */}
      <rect
        x={op.u0 + frameT}
        y={yTop + frameT}
        width={Math.max(0.05, w - frameT * 2)}
        height={Math.max(0.05, h - frameT * 2)}
        fill="none"
        stroke={spec.frameColor}
        strokeWidth="0.045"
      />

      {/* 上亮子横梃 */}
      {hasTransom ? (
        <line x1={op.u0 + frameT} y1={transomY} x2={op.u1 - frameT} y2={transomY} stroke={spec.frameColor} strokeWidth="0.055" />
      ) : null}

      {/* 自适应竖梃分格 + GB/T 50104 平开窗虚线开启符 */}
      {Array.from({ length: mullions }).map((_, mi) => {
        const mx = op.u0 + (w * (mi + 1)) / paneCount;
        return (
          <line
            key={mi}
            x1={mx}
            y1={isDoor && hasTransom ? transomY : yTop + frameT}
            x2={mx}
            y2={yBot - frameT}
            stroke={spec.frameColor}
            strokeWidth="0.052"
          />
        );
      })}
      {!isDoor && !isTallGlazing && w >= 1.1 && h >= 0.9 ? (
        <g stroke={spec.frameColor} strokeOpacity="0.34" strokeWidth="0.032" strokeDasharray="0.18 0.12" fill="none">
          {Array.from({ length: Math.min(2, paneCount) }).map((_, idx) => {
            const p0 = op.u0 + (idx === 0 ? frameT : w - w / paneCount);
            const p1 = op.u0 + (idx === 0 ? w / paneCount : w - frameT);
            const py0 = hasTransom ? transomY : yTop + frameT;
            const py1 = yBot - frameT;
            const midY = (py0 + py1) / 2;
            return idx === 0 ? (
              <polyline key={idx} points={`${p1},${py0} ${p0},${midY} ${p1},${py1}`} />
            ) : (
              <polyline key={idx} points={`${p0},${py0} ${p1},${midY} ${p0},${py1}`} />
            );
          })}
        </g>
      ) : null}

      {/* 落地窗安全护栏（+1.05m） */}
      {isTallGlazing && h > 1.35 ? (
        <g stroke={spec.frameColor} strokeWidth="0.045" opacity="0.84">
          <line x1={op.u0 + frameT} y1={toY(op.z0 + 1.05)} x2={op.u1 - frameT} y2={toY(op.z0 + 1.05)} />
          <line x1={op.u0 + frameT} y1={toY(op.z0 + 0.9)} x2={op.u1 - frameT} y2={toY(op.z0 + 0.9)} strokeWidth="0.025" />
        </g>
      ) : null}

      {/* 常规窗：突出石材/金属窗台板 + 滴水线暗影 */}
      {!isDoor && op.z0 > 0.35 ? (
        <>
          {showShadows ? (
            <rect x={op.u0 - 0.08} y={yBot + 0.08} width={w + 0.16} height={0.14} fill="#0f172a" fillOpacity="0.16" />
          ) : null}
          <rect x={op.u0 - 0.1} y={yBot - 0.01} width={w + 0.2} height={0.1} fill={spec.roofColor} stroke={spec.frameColor} strokeWidth="0.038" />
        </>
      ) : null}

      {/* 主入口门洞：暖色背光大厅玻璃、双门拉手、门头匾额、双斜拉杆雨棚与花岗岩踏步 */}
      {isDoor ? (
        <>
          <rect
            x={op.u0 + frameT * 1.4}
            y={hasTransom ? transomY + frameT * 0.7 : yTop + frameT * 1.6}
            width={Math.max(0.05, w - frameT * 2.8)}
            height={Math.max(0.2, (hasTransom ? yBot - transomY : h) - frameT * 2.6)}
            fill="#fef3c7"
            fillOpacity="0.38"
            stroke={spec.frameColor}
            strokeWidth="0.04"
          />
          <line
            x1={(op.u0 + op.u1) / 2 - 0.14}
            y1={yBot - 1.12}
            x2={(op.u0 + op.u1) / 2 - 0.14}
            y2={yBot - 0.68}
            stroke="#e2e8f0"
            strokeWidth="0.075"
            strokeLinecap="round"
          />
          <line
            x1={(op.u0 + op.u1) / 2 + 0.14}
            y1={yBot - 1.12}
            x2={(op.u0 + op.u1) / 2 + 0.14}
            y2={yBot - 0.68}
            stroke="#e2e8f0"
            strokeWidth="0.075"
            strokeLinecap="round"
          />
          {op.z0 < 0.3 ? (
            <>
              {showShadows ? (
                <polygon
                  points={`${op.u0 - 0.62},${yTop + 0.04} ${op.u1 + 0.62},${yTop + 0.04} ${op.u1 + 1.02},${yTop + 0.68} ${op.u0 - 0.22},${yTop + 0.68}`}
                  fill="#0f172a"
                  fillOpacity="0.18"
                />
              ) : null}
              {/* 钢拉杆雨棚斜杆 */}
              <line x1={op.u0 - 0.32} y1={yTop - 0.18} x2={op.u0 - 0.05} y2={yTop - 0.72} stroke="#334155" strokeWidth="0.055" />
              <line x1={op.u1 + 0.32} y1={yTop - 0.18} x2={op.u1 + 0.05} y2={yTop - 0.72} stroke="#334155" strokeWidth="0.055" />
              <circle cx={op.u0 - 0.05} cy={yTop - 0.72} r="0.06" fill="#0f172a" />
              <circle cx={op.u1 + 0.05} cy={yTop - 0.72} r="0.06" fill="#0f172a" />
              <rect x={op.u0 - 0.64} y={yTop - 0.2} width={w + 1.28} height={0.22} fill={spec.roofColor} stroke="#0f172a" strokeWidth="0.08" />
              {/* 入口双级花岗岩踏步 */}
              <rect x={op.u0 - 0.42} y={yBot - 0.16} width={w + 0.84} height={0.16} fill="#cbd5e1" stroke="#334155" strokeWidth="0.05" />
              <rect x={op.u0 - 0.64} y={yBot - 0.04} width={w + 1.28} height={0.1} fill="#94a3b8" stroke="#334155" strokeWidth="0.04" />
            </>
          ) : null}
        </>
      ) : null}
    </g>
  );
}

/** 生成剖面真实锯齿踏步折线（每跑踏步+踢面+斜底板）。 */
function buildSawtoothPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  steps = 8,
  waist = 0.14,
): string {
  const dx = (x2 - x1) / steps;
  const dy = (y2 - y1) / steps;
  const pts: string[] = [`M ${x1.toFixed(2)} ${y1.toFixed(2)}`];
  for (let i = 0; i < steps; i += 1) {
    const sx = x1 + dx * i;
    const syTop = y1 + dy * (i + 1);
    const sxNext = x1 + dx * (i + 1);
    pts.push(`L ${sx.toFixed(2)} ${syTop.toFixed(2)}`);
    pts.push(`L ${sxNext.toFixed(2)} ${syTop.toFixed(2)}`);
  }
  pts.push(`L ${x2.toFixed(2)} ${(y2 + waist).toFixed(2)}`);
  pts.push(`L ${x1.toFixed(2)} ${(y1 + waist).toFixed(2)}`);
  pts.push('Z');
  return pts.join(' ');
}

export function FacadeElevationSvg({
  svgRef,
  proj,
  roofProj,
  spec,
  showShadows,
  showEntourage,
  showSuggestedOpenings,
  showCallouts = true,
  className = 'h-[460px] w-full select-none',
}: FacadeElevationSvgProps) {
  const viewMeta = ELEVATION_VIEW_META[proj.view];
  const isSection = viewMeta.isSection;
  const isRoofPlan = viewMeta.isRoofPlan;

  // ── 第五立面（屋顶与露台平面图） ──
  if (isRoofPlan) {
    const roofPad = Math.max(4.4, Math.max(roofProj.spanX, roofProj.spanY) * 0.22);
    const roofVbX = roofProj.minX - roofPad;
    const roofVbY = roofProj.minY - roofPad;
    const roofVbW = roofProj.spanX + roofPad * 2;
    const roofVbH = roofProj.spanY + roofPad * 2;

    const roofFillForBlock = (isTerrace: boolean) => {
      if (spec.roofFinish === 'green') return 'url(#roof-green-pattern)';
      if (spec.roofFinish === 'solar') return 'url(#roof-solar-pattern)';
      if (spec.roofFinish === 'terrace' || isTerrace) return 'url(#roof-terrace-pattern)';
      if (spec.roofFinish === 'pitched-tile') return spec.roofColor;
      return '#e2e8f0';
    };

    const xBays: Array<{ u0: number; u1: number; label: string }> = [];
    for (let i = 0; i < roofProj.gridXLines.length - 1; i += 1) {
      const a = roofProj.gridXLines[i]!;
      const b = roofProj.gridXLines[i + 1]!;
      if (b.u - a.u >= 1.2) xBays.push({ u0: a.u, u1: b.u, label: `${((b.u - a.u) * 1000).toFixed(0)}` });
    }

    return (
      <svg
        ref={svgRef}
        viewBox={`${roofVbX} ${roofVbY} ${roofVbW} ${roofVbH}`}
        preserveAspectRatio="xMidYMid meet"
        className={className}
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
          <pattern id="roof-hvac-louver" width="0.4" height="0.35" patternUnits="userSpaceOnUse">
            <rect width="0.4" height="0.35" fill="#cbd5e1" />
            <line x1="0" y1="0.17" x2="0.4" y2="0.17" stroke="#475569" strokeWidth="0.07" />
          </pattern>
        </defs>

        {/* 01 双向轴网与开间尺寸链 */}
        <g id="01_Axes_双向轴网">
          {roofProj.gridXLines.map((gx) => (
            <g key={gx.id}>
              <line
                x1={gx.u}
                y1={roofProj.minY - roofPad * 0.56}
                x2={gx.u}
                y2={roofProj.maxY + roofPad * 0.58}
                stroke="#ef4444"
                strokeOpacity="0.32"
                strokeWidth="0.05"
                strokeDasharray="0.9 0.3 0.14 0.3"
              />
              <circle cx={gx.u} cy={roofProj.maxY + roofPad * 0.74} r={0.56} fill="#ffffff" stroke="#ef4444" strokeWidth="0.06" />
              <text x={gx.u} y={roofProj.maxY + roofPad * 0.74 + 0.2} textAnchor="middle" fontSize="0.58" fill="#dc2626" fontWeight="700">
                {gx.label}
              </text>
            </g>
          ))}
          {xBays.map((bd, idx) => (
            <g key={idx} stroke="#475569" strokeWidth="0.045">
              <line x1={bd.u0} y1={roofProj.maxY + roofPad * 0.44} x2={bd.u1} y2={roofProj.maxY + roofPad * 0.44} />
              <text x={(bd.u0 + bd.u1) / 2} y={roofProj.maxY + roofPad * 0.44 - 0.14} textAnchor="middle" fontSize="0.48" fill="#475569" stroke="none">
                {bd.label}
              </text>
            </g>
          ))}
          {roofProj.gridYLines.map((gy) => (
            <g key={gy.id}>
              <line
                x1={roofProj.minX - roofPad * 0.56}
                y1={gy.u}
                x2={roofProj.maxX + roofPad * 0.56}
                y2={gy.u}
                stroke="#ef4444"
                strokeOpacity="0.32"
                strokeWidth="0.05"
                strokeDasharray="0.9 0.3 0.14 0.3"
              />
              <circle cx={roofProj.minX - roofPad * 0.72} cy={gy.u} r={0.56} fill="#ffffff" stroke="#ef4444" strokeWidth="0.06" />
              <text x={roofProj.minX - roofPad * 0.72} y={gy.u + 0.2} textAnchor="middle" fontSize="0.58" fill="#dc2626" fontWeight="700">
                {gy.label}
              </text>
            </g>
          ))}
        </g>

        {/* 02 屋面轮廓、投影阴影、双线女儿墙压顶与露台护栏 */}
        <g id="02_Roof_屋面与露台">
          {roofProj.blocks.map((b) => {
            const w = b.x1 - b.x0;
            const d = b.y1 - b.y0;
            const parapetW = 0.35;
            const shOff = Math.min(2.2, b.elev * 0.12);
            return (
              <g key={b.id}>
                {showShadows ? (
                  <rect x={b.x0 + shOff} y={b.y0 + shOff} width={w} height={d} fill="#0f172a" fillOpacity="0.14" />
                ) : null}
                <rect x={b.x0} y={b.y0} width={w} height={d} fill={spec.roofColor} stroke="#0f172a" strokeWidth="0.18" />
                {b.roofType === 'flat' && w > parapetW * 4 && d > parapetW * 4 ? (
                  <>
                    <rect
                      x={b.x0 + parapetW}
                      y={b.y0 + parapetW}
                      width={w - parapetW * 2}
                      height={d - parapetW * 2}
                      fill={roofFillForBlock(b.isTerrace)}
                      stroke="#334155"
                      strokeWidth="0.08"
                    />
                    <rect
                      x={b.x0 + parapetW * 0.45}
                      y={b.y0 + parapetW * 0.45}
                      width={w - parapetW * 0.9}
                      height={d - parapetW * 0.9}
                      fill="none"
                      stroke="#e2e8f0"
                      strokeOpacity="0.55"
                      strokeWidth="0.055"
                    />
                  </>
                ) : null}
              </g>
            );
          })}
        </g>

        {/* 03 屋脊线与排水找坡线/水落口箭头 */}
        <g id="03_Ridge_屋脊与找坡">
          {roofProj.blocks.map((b) => {
            const midX = (b.x0 + b.x1) / 2;
            const midY = (b.y0 + b.y1) / 2;
            if (b.roofType === 'gable') {
              return <line key={b.id} x1={b.x0} y1={midY} x2={b.x1} y2={midY} stroke="#0f172a" strokeWidth="0.16" />;
            }
            if (b.roofType === 'hip') {
              const inset = Math.min((b.x1 - b.x0) * 0.25, (b.y1 - b.y0) * 0.35);
              return (
                <g key={b.id} stroke="#0f172a" strokeWidth="0.13">
                  <line x1={b.x0 + inset} y1={midY} x2={b.x1 - inset} y2={midY} />
                  <line x1={b.x0} y1={b.y0} x2={b.x0 + inset} y2={midY} />
                  <line x1={b.x0} y1={b.y1} x2={b.x0 + inset} y2={midY} />
                  <line x1={b.x1} y1={b.y0} x2={b.x1 - inset} y2={midY} />
                  <line x1={b.x1} y1={b.y1} x2={b.x1 - inset} y2={midY} />
                </g>
              );
            }
            return (
              <g key={b.id} stroke="#475569" strokeWidth="0.055" strokeDasharray="0.45 0.22">
                <line x1={b.x0 + 0.6} y1={b.y0 + 0.6} x2={midX} y2={midY} />
                <line x1={b.x1 - 0.6} y1={b.y0 + 0.6} x2={midX} y2={midY} />
                <line x1={b.x0 + 0.6} y1={b.y1 - 0.6} x2={midX} y2={midY} />
                <line x1={b.x1 - 0.6} y1={b.y1 - 0.6} x2={midX} y2={midY} />
                <circle cx={b.x0 + 0.6} cy={b.y0 + 0.6} r="0.2" fill="#0284c7" stroke="#ffffff" strokeWidth="0.05" />
                <circle cx={b.x1 - 0.6} cy={b.y0 + 0.6} r="0.2" fill="#0284c7" stroke="#ffffff" strokeWidth="0.05" />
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
                {showShadows ? (
                  <rect x={c.x0 + 0.45} y={c.y0 + 0.45} width={w} height={d} fill="#0f172a" fillOpacity="0.14" />
                ) : null}
                <rect
                  x={c.x0}
                  y={c.y0}
                  width={w}
                  height={d}
                  fill={c.style === 'skylight' ? spec.glazingColor : c.style === 'pavilion' ? spec.accentColor : '#ffffff'}
                  fillOpacity={c.style === 'pergola' ? 0.25 : 0.78}
                  stroke={spec.frameColor}
                  strokeWidth="0.13"
                />
                {c.style === 'pergola'
                  ? bars.map((x, idx) => (
                      <line key={idx} x1={x} y1={c.y0} x2={x} y2={c.y1} stroke={spec.accentColor} strokeWidth="0.09" />
                    ))
                  : null}
                {c.style === 'skylight' ? (
                  <g stroke={spec.frameColor} strokeWidth="0.07">
                    <line x1={c.x0} y1={c.y0} x2={c.x1} y2={c.y1} />
                    <line x1={c.x0} y1={c.y1} x2={c.x1} y2={c.y0} />
                    <line x1={(c.x0 + c.x1) / 2} y1={c.y0} x2={(c.x0 + c.x1) / 2} y2={c.y1} />
                  </g>
                ) : null}
              </g>
            );
          })}
        </g>

        {/* 05 出屋面楼梯间与设备百叶围挡 */}
        <g id="05_RoofStairs_出屋面楼梯间">
          {roofProj.roofStairs.map((st) => (
            <g key={st.id}>
              {showShadows ? (
                <rect x={st.x0 + 0.5} y={st.y0 + 0.5} width={st.x1 - st.x0} height={st.y1 - st.y0} fill="#0f172a" fillOpacity="0.18" />
              ) : null}
              <rect x={st.x0} y={st.y0} width={st.x1 - st.x0} height={st.y1 - st.y0} fill="#cbd5e1" stroke="#0f172a" strokeWidth="0.14" />
              <rect x={st.x1 + 0.4} y={st.y0 + 0.4} width={2.4} height={Math.min(2.6, (st.y1 - st.y0) * 0.65)} fill="url(#roof-hvac-louver)" stroke="#475569" strokeWidth="0.08" />
              <text x={(st.x0 + st.x1) / 2} y={(st.y0 + st.y1) / 2 + 0.18} textAnchor="middle" fontSize="0.52" fill="#0f172a" fontWeight="600">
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
              x={b.x0 + 0.72}
              y={b.y0 + 1.4}
              fontSize="0.56"
              fill="#0f172a"
              fontWeight="700"
              stroke="#ffffff"
              strokeWidth="0.16"
              paintOrder="stroke"
            >
              {b.isTerrace ? '上人露台' : '屋面'} +{b.elev.toFixed(2)}（i={spec.roofSlopePct}%）
            </text>
          ))}
          <g transform={`translate(${roofProj.maxX + roofPad * 0.55}, ${roofProj.minY - roofPad * 0.35})`}>
            <circle cx="0" cy="0" r="0.72" fill="#ffffff" stroke="#0f172a" strokeWidth="0.08" />
            <polygon points="0,-0.62 -0.22,0.18 0,0.02 0.22,0.18" fill="#0f172a" />
            <text x="0" y="-0.92" textAnchor="middle" fontSize="0.55" fill="#0f172a" fontWeight="700">
              N
            </text>
          </g>
        </g>
      </svg>
    );
  }

  // ── 四向立面 & A-A / B-B 施工级剖面 ──
  const padLeft = Math.max(5.8, proj.spanM * 0.22);
  const padRight =
    showCallouts && !isSection ? Math.max(14.5, proj.spanM * 0.34) : Math.max(3.8, proj.spanM * 0.14);
  const padTop = Math.max(2.2, proj.maxHeightM * 0.14);
  const padBottom = 4.0;
  const vbX = proj.minU - padLeft;
  const vbW = proj.spanM + padLeft + padRight;
  const topZ = proj.maxHeightM + padTop;
  const vbH = topZ + padBottom;
  const toY = (z: number) => topZ - z;
  const groundY = toY(0);

  const visibleOpenings = showSuggestedOpenings
    ? [...proj.openings, ...proj.suggestedOpenings]
    : proj.openings;

  const frontBlock = proj.blocks[proj.blocks.length - 1];
  const entryCandidate = visibleOpenings.find((o) => o.kind === 'door' && o.z0 < 0.35);

  const bayDims: Array<{ u0: number; u1: number; label: string }> = [];
  for (let i = 0; i < proj.gridLines.length - 1; i += 1) {
    const a = proj.gridLines[i]!;
    const b = proj.gridLines[i + 1]!;
    const span = b.u - a.u;
    if (span >= 1.2) {
      bayDims.push({ u0: a.u, u1: b.u, label: `${(span * 1000).toFixed(0)}` });
    }
  }

  const calloutTargetBlock = frontBlock ?? proj.blocks[0];
  const calloutItems =
    showCallouts && !isSection && calloutTargetBlock
      ? [
          {
            idx: '①',
            label: `压顶 · ${spec.roofName.slice(0, 8)}`,
            z: calloutTargetBlock.z1 + Math.max(0.2, calloutTargetBlock.roofHeight * 0.65),
            u: calloutTargetBlock.u1 - 0.35,
          },
          {
            idx: '②',
            label: `外墙 · ${spec.exteriorWallName.slice(0, 8)}`,
            z: calloutTargetBlock.z0 + (calloutTargetBlock.z1 - calloutTargetBlock.z0) * 0.72,
            u: calloutTargetBlock.u1 - 0.85,
          },
          {
            idx: '③',
            label: `遮阳 · ${spec.accentName.slice(0, 7)} (${spec.moduleM}m)`,
            z: calloutTargetBlock.z0 + (calloutTargetBlock.z1 - calloutTargetBlock.z0) * 0.5,
            u: calloutTargetBlock.u1 - 1.15,
          },
          {
            idx: '④',
            label: `门窗 · ${spec.frameName.slice(0, 8)}`,
            z: calloutTargetBlock.z0 + (calloutTargetBlock.z1 - calloutTargetBlock.z0) * 0.28,
            u: calloutTargetBlock.u1 - 1.3,
          },
          {
            idx: '⑤',
            label: '勒脚 · 烧面花岗岩 (+0.45m)',
            z: 0.22,
            u: calloutTargetBlock.u1 - 0.2,
          },
        ]
      : [];
  const calloutLabelX = proj.maxU + 2.9;

  return (
    <svg
      ref={svgRef}
      viewBox={`${vbX} 0 ${vbW} ${vbH}`}
      preserveAspectRatio="xMidYMid meet"
      className={className}
      role="img"
      aria-label={`${viewMeta.label} 建筑图纸`}
    >
      <defs>
        <linearGradient id="elev-sky-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e6f0fa" />
          <stop offset="68%" stopColor="#f5f8fc" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>

        <linearGradient id="elev-glass-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#e0f2fe" />
          <stop offset="45%" stopColor={spec.glazingColor} />
          <stop offset="100%" stopColor="#7dd3fc" stopOpacity="0.9" />
        </linearGradient>

        <pattern id="elev-section-hatch" width="0.45" height="0.45" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="0.45" stroke="#1e293b" strokeWidth="0.09" />
        </pattern>
        <pattern id="elev-insul-hatch" width="0.6" height="0.3" patternUnits="userSpaceOnUse">
          <path d="M0,0.15 Q0.15,0 0.3,0.15 T0.6,0.15" fill="none" stroke="#64748b" strokeWidth="0.04" />
        </pattern>
        <pattern id="elev-earth-hatch" width="1.2" height="0.8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <line x1="0" y1="0" x2="0" y2="0.8" stroke="#94a3b8" strokeWidth="0.06" />
          <line x1="0.22" y1="0" x2="0.22" y2="0.8" stroke="#94a3b8" strokeWidth="0.04" />
        </pattern>

        <pattern id="mat-concrete" width="2.4" height="1.2" patternUnits="userSpaceOnUse">
          <rect width="2.4" height="1.2" fill="none" stroke="#64748b" strokeOpacity="0.24" strokeWidth="0.04" />
          <circle cx="0.3" cy="0.3" r="0.035" fill="#475569" fillOpacity="0.38" />
          <circle cx="2.1" cy="0.3" r="0.035" fill="#475569" fillOpacity="0.38" />
          <circle cx="0.3" cy="0.9" r="0.035" fill="#475569" fillOpacity="0.38" />
          <circle cx="2.1" cy="0.9" r="0.035" fill="#475569" fillOpacity="0.38" />
        </pattern>
        <pattern id="mat-plaster" width="1.8" height="1.8" patternUnits="userSpaceOnUse">
          <circle cx="0.4" cy="0.5" r="0.03" fill="#9a8b76" fillOpacity="0.24" />
          <circle cx="1.2" cy="1.1" r="0.025" fill="#9a8b76" fillOpacity="0.2" />
          <line x1="0" y1="1.78" x2="1.8" y2="1.78" stroke="#9a8b76" strokeOpacity="0.16" strokeWidth="0.03" />
        </pattern>
        <pattern id="mat-stone" width="2.0" height="0.9" patternUnits="userSpaceOnUse">
          <path d="M 0 0.45 H 2.0 M 0 0.9 H 2.0 M 1.0 0 V 0.45 M 0.4 0.45 V 0.9 M 1.6 0.45 V 0.9" stroke="#7c6d58" strokeOpacity="0.28" strokeWidth="0.035" fill="none" />
        </pattern>
        <pattern id="mat-brick" width="1.0" height="0.5" patternUnits="userSpaceOnUse">
          <path d="M 0 0.25 H 1.0 M 0 0.5 H 1.0 M 0.5 0 V 0.25 M 0 0.25 V 0.5 M 1.0 0.25 V 0.5" stroke="#7c2d12" strokeOpacity="0.26" strokeWidth="0.03" fill="none" />
        </pattern>
        <pattern id="mat-metal" width="1.5" height="1.0" patternUnits="userSpaceOnUse">
          <rect width="1.5" height="1.0" fill="none" stroke="#475569" strokeOpacity="0.28" strokeWidth="0.045" />
          <line x1="0.75" y1="0" x2="0.75" y2="1.0" stroke="#64748b" strokeOpacity="0.16" strokeWidth="0.025" />
        </pattern>
        <pattern id="mat-roof-tile" width="0.55" height="0.5" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="0" y2="0.5" stroke="#0f172a" strokeOpacity="0.3" strokeWidth="0.045" />
          <line x1="0.48" y1="0.48" x2="0.55" y2="0.48" stroke="#0f172a" strokeOpacity="0.22" strokeWidth="0.03" />
        </pattern>
      </defs>

      {/* 背景天空渐变（立面） / 纯白（剖面） */}
      <rect x={vbX} y={0} width={vbW} height={groundY} fill={isSection ? '#ffffff' : 'url(#elev-sky-grad)'} />
      {/* 地下土壤截面 */}
      <rect
        x={proj.minU - padLeft * 0.85}
        y={groundY}
        width={proj.spanM + padLeft * 0.85 + Math.min(padRight, 6.2)}
        height={isSection ? 1.25 : 0.48}
        fill={isSection ? 'url(#elev-earth-hatch)' : '#e2e8f0'}
        fillOpacity={isSection ? 0.58 : 0.45}
      />

      {/* 01 楼层标高线 + 左侧竖向尺寸链 */}
      <g id="01_Levels_标高线">
        {proj.levels.map((lv, idx) => {
          const y = toY(lv.elev);
          const nextLv = proj.levels[idx + 1];
          const dimX = proj.minU - padLeft * 0.24;
          return (
            <g key={lv.floor}>
              <line
                x1={proj.minU - padLeft * 0.82}
                y1={y}
                x2={proj.maxU + 2.8}
                y2={y}
                stroke="#94a3b8"
                strokeWidth="0.04"
                strokeDasharray="0.7 0.3"
              />
              <polygon
                points={`${proj.minU - padLeft * 0.78},${y} ${proj.minU - padLeft * 0.78 - 0.3},${y - 0.34} ${proj.minU - padLeft * 0.78 + 0.3},${y - 0.34}`}
                fill={lv.elev === 0 ? '#0f172a' : 'none'}
                stroke="#334155"
                strokeWidth="0.055"
              />
              <text x={proj.minU - padLeft * 0.78 + 0.42} y={y - 0.14} fontSize="0.52" fill="#334155" fontWeight="600">
                {lv.label} {lv.elev === 0 ? '±0.000' : `+${lv.elev.toFixed(2)}`}
              </text>
              {nextLv ? (
                <g stroke="#475569" strokeWidth="0.045">
                  <line x1={dimX} y1={y} x2={dimX} y2={toY(nextLv.elev)} />
                  <line x1={dimX - 0.16} y1={y + 0.12} x2={dimX + 0.16} y2={y - 0.12} />
                  <text
                    x={dimX - 0.26}
                    y={(y + toY(nextLv.elev)) / 2 + 0.14}
                    textAnchor="end"
                    fontSize="0.46"
                    fill="#334155"
                    stroke="#ffffff"
                    strokeWidth="0.18"
                    paintOrder="stroke"
                    fontWeight="600"
                  >
                    {(nextLv.floorHeight * 1000).toFixed(0)}
                  </text>
                </g>
              ) : null}
            </g>
          );
        })}
        <line
          x1={proj.minU - padLeft * 0.82}
          y1={toY(proj.maxHeightM)}
          x2={proj.maxU + 2.8}
          y2={toY(proj.maxHeightM)}
          stroke="#475569"
          strokeWidth="0.045"
          strokeDasharray="0.5 0.25"
        />
        <text x={proj.minU - padLeft * 0.78 + 0.42} y={toY(proj.maxHeightM) - 0.16} fontSize="0.54" fill="#0f172a" fontWeight="700">
          屋顶 +{proj.maxHeightM.toFixed(2)}
        </text>
        <g stroke="#0f172a" strokeWidth="0.055">
          <line x1={proj.minU - padLeft * 0.12} y1={groundY} x2={proj.minU - padLeft * 0.12} y2={toY(proj.maxHeightM)} />
          <line x1={proj.minU - padLeft * 0.12 - 0.16} y1={groundY + 0.12} x2={proj.minU - padLeft * 0.12 + 0.16} y2={groundY - 0.12} />
          <line x1={proj.minU - padLeft * 0.12 - 0.16} y1={toY(proj.maxHeightM) + 0.12} x2={proj.minU - padLeft * 0.12 + 0.16} y2={toY(proj.maxHeightM) - 0.12} />
        </g>
      </g>

      {/* 02 建筑轴号与双排水平尺寸链 */}
      <g id="02_Axes_轴号">
        {proj.gridLines.map((g) => (
          <g key={g.id}>
            <line
              x1={g.u}
              y1={toY(proj.maxHeightM) - 0.55}
              x2={g.u}
              y2={groundY + 1.85}
              stroke="#ef4444"
              strokeOpacity="0.28"
              strokeWidth="0.04"
              strokeDasharray="0.9 0.3 0.14 0.3"
            />
            <circle cx={g.u} cy={groundY + 2.55} r={0.54} fill="#ffffff" stroke="#ef4444" strokeWidth="0.06" />
            <text x={g.u} y={groundY + 2.75} textAnchor="middle" fontSize="0.58" fill="#dc2626" fontWeight="700">
              {g.label}
            </text>
          </g>
        ))}
        {bayDims.map((bd, idx) => (
          <g key={idx} stroke="#475569" strokeWidth="0.04">
            <line x1={bd.u0} y1={groundY + 1.05} x2={bd.u1} y2={groundY + 1.05} />
            <line x1={bd.u0 - 0.1} y1={groundY + 1.15} x2={bd.u0 + 0.1} y2={groundY + 0.95} />
            <line x1={bd.u1 - 0.1} y1={groundY + 1.15} x2={bd.u1 + 0.1} y2={groundY + 0.95} />
            <text x={(bd.u0 + bd.u1) / 2} y={groundY + 0.92} textAnchor="middle" fontSize="0.44" fill="#475569" stroke="none">
              {bd.label}
            </text>
          </g>
        ))}
        <g stroke="#0f172a" strokeWidth="0.05">
          <line x1={proj.minU} y1={groundY + 1.66} x2={proj.maxU} y2={groundY + 1.66} />
          <line x1={proj.minU - 0.1} y1={groundY + 1.76} x2={proj.minU + 0.1} y2={groundY + 1.56} />
          <line x1={proj.maxU - 0.1} y1={groundY + 1.76} x2={proj.maxU + 0.1} y2={groundY + 1.56} />
          <text x={(proj.minU + proj.maxU) / 2} y={groundY + 1.53} textAnchor="middle" fontSize="0.48" fill="#0f172a" fontWeight="700" stroke="none">
            {(proj.spanM * 1000).toFixed(0)}
          </text>
        </g>
      </g>

      {/* 配景树（避开左侧竖向尺寸链与右侧构造引出线） */}
      {showEntourage && !isSection ? (
        <g id="02b_Entourage_Trees">
          <EntourageTree x={proj.minU - padLeft * 0.72} groundY={groundY} height={Math.min(7.8, proj.maxHeightM * 0.56)} />
          <EntourageTree x={proj.maxU + 2.0} groundY={groundY} height={Math.min(6.2, proj.maxHeightM * 0.44)} />
        </g>
      ) : null}

      {/* 03 立面/剖面建筑体块、退台护栏、变形缝、雨水管、主材肌理与女儿墙 */}
      <g id="03_Massing_立面体块">
        {proj.blocks.map((b) => {
          const w = b.u1 - b.u0;
          const h = b.z1 - b.z0;
          const yTop = toY(b.z1);
          const isBack = b.depthRank < 0.45 && proj.blocks.length > 1;
          const canopyInset = Math.max(1.2, w * 0.22);
          const showCanopy = b.roofType === 'flat' && spec.terraceCanopy !== 'none' && w >= 4;
          const canopyTopY = toY(b.z1 + Math.max(0.8, spec.canopyHeightM));

          return (
            <g key={b.id}>
              {b.steppedTiers && b.steppedTiers.length > 0 ? (
                b.steppedTiers.map((tier, ti) => {
                  const tw = tier.u1 - tier.u0;
                  const th = tier.z1 - tier.z0;
                  const prevTier = b.steppedTiers![ti - 1];
                  return (
                    <g key={ti}>
                      <rect
                        x={tier.u0}
                        y={toY(tier.z1)}
                        width={tw}
                        height={th}
                        fill={isSection ? '#f8fafc' : spec.exteriorWallColor}
                        stroke="#0f172a"
                        strokeWidth={isBack ? 0.095 : 0.15}
                      />
                      {!isSection ? (
                        <rect x={tier.u0} y={toY(tier.z1)} width={tw} height={th} fill={wallPatternId(spec.presetId)} pointerEvents="none" />
                      ) : null}
                      {/* 退台露台玻璃护栏（1.05m） */}
                      {prevTier && prevTier.u0 < tier.u0 - 0.35 ? (
                        <g stroke={spec.frameColor} strokeWidth="0.05">
                          <rect x={prevTier.u0} y={toY(tier.z0 + 1.05)} width={tier.u0 - prevTier.u0} height={1.05} fill={spec.glazingColor} fillOpacity="0.45" />
                        </g>
                      ) : null}
                      {prevTier && prevTier.u1 > tier.u1 + 0.35 ? (
                        <g stroke={spec.frameColor} strokeWidth="0.05">
                          <rect x={tier.u1} y={toY(tier.z0 + 1.05)} width={prevTier.u1 - tier.u1} height={1.05} fill={spec.glazingColor} fillOpacity="0.45" />
                        </g>
                      ) : null}
                    </g>
                  );
                })
              ) : (
                <rect
                  x={b.u0}
                  y={yTop}
                  width={w}
                  height={h}
                  fill={isSection ? '#f8fafc' : spec.exteriorWallColor}
                  stroke="#0f172a"
                  strokeWidth={isSection && b.isCut ? 0.2 : isBack ? 0.095 : 0.16}
                />
              )}

              {!isSection ? (
                <>
                  {!b.steppedTiers ? (
                    <rect x={b.u0} y={yTop} width={w} height={h} fill={wallPatternId(spec.presetId)} pointerEvents="none" />
                  ) : null}
                  {isBack ? <rect x={b.u0} y={yTop} width={w} height={h} fill="#ffffff" fillOpacity="0.22" pointerEvents="none" /> : null}
                  {/* 轴线结构分缝 */}
                  {proj.gridLines
                    .filter((g) => g.u > b.u0 + 0.8 && g.u < b.u1 - 0.8)
                    .map((g) => (
                      <line key={`cj_${g.id}`} x1={g.u} y1={yTop} x2={g.u} y2={groundY} stroke="#475569" strokeOpacity="0.22" strokeWidth="0.035" />
                    ))}
                  {/* 建筑外角雨落水管与抱箍 */}
                  {w >= 6 ? (
                    <g stroke="#334155" strokeWidth="0.045" fill="#64748b" fillOpacity="0.55">
                      <rect x={b.u0 + 0.24} y={yTop} width={0.14} height={h} />
                      <rect x={b.u1 - 0.38} y={yTop} width={0.14} height={h} />
                      {b.floorElevs.map((fe) => (
                        <g key={`cl_${fe}`}>
                          <line x1={b.u0 + 0.18} y1={toY(fe)} x2={b.u0 + 0.44} y2={toY(fe)} strokeWidth="0.06" />
                          <line x1={b.u1 - 0.44} y1={toY(fe)} x2={b.u1 - 0.18} y2={toY(fe)} strokeWidth="0.06" />
                        </g>
                      ))}
                    </g>
                  ) : null}
                  {/* 首层石材/深灰混凝土勒脚基座 */}
                  {b.z0 < 0.2 ? (
                    <rect x={b.u0} y={groundY - 0.45} width={w} height={0.45} fill={spec.roofColor} fillOpacity="0.52" stroke="#334155" strokeWidth="0.048" />
                  ) : null}
                  {/* 层间结构腰线与暗缝阴影 */}
                  {b.floorElevs.map((fe) => (
                    <g key={fe}>
                      <rect x={b.u0} y={toY(fe) - 0.08} width={w} height={0.22} fill={spec.accentColor} fillOpacity="0.46" stroke="#475569" strokeWidth="0.035" />
                      {showShadows ? (
                        <rect x={b.u0} y={toY(fe) + 0.14} width={w} height={0.14} fill="#0f172a" fillOpacity="0.09" />
                      ) : null}
                    </g>
                  ))}
                </>
              ) : null}

              {/* 屋顶 / 女儿墙压顶 / 檐下投影 */}
              {b.roofType === 'gable' || b.roofType === 'hip' ? (
                <g>
                  <polygon
                    points={`${b.u0 - 0.34},${yTop} ${(b.u0 + b.u1) / 2},${toY(b.z1 + b.roofHeight)} ${b.u1 + 0.34},${yTop}`}
                    fill={spec.roofColor}
                    stroke="#0f172a"
                    strokeWidth="0.14"
                  />
                  <polygon
                    points={`${b.u0 - 0.34},${yTop} ${(b.u0 + b.u1) / 2},${toY(b.z1 + b.roofHeight)} ${b.u1 + 0.34},${yTop}`}
                    fill="url(#mat-roof-tile)"
                    pointerEvents="none"
                  />
                  {showShadows && !isSection ? (
                    <rect x={b.u0} y={yTop} width={w} height={0.34} fill="#0f172a" fillOpacity="0.15" />
                  ) : null}
                </g>
              ) : b.roofType === 'shed' ? (
                <g>
                  <polygon
                    points={`${b.u0 - 0.3},${yTop} ${b.u1 + 0.3},${toY(b.z1 + b.roofHeight)} ${b.u1},${yTop}`}
                    fill={spec.roofColor}
                    stroke="#0f172a"
                    strokeWidth="0.14"
                  />
                  {showShadows && !isSection ? (
                    <rect x={b.u0} y={yTop} width={w} height={0.3} fill="#0f172a" fillOpacity="0.14" />
                  ) : null}
                </g>
              ) : (
                <>
                  {showCanopy ? (
                    spec.terraceCanopy === 'skylight' ? (
                      <polygon
                        points={`${b.u0 + canopyInset},${yTop} ${(b.u0 + b.u1) / 2},${canopyTopY} ${b.u1 - canopyInset},${yTop}`}
                        fill="url(#elev-glass-grad)"
                        fillOpacity="0.86"
                        stroke={spec.frameColor}
                        strokeWidth="0.1"
                      />
                    ) : (
                      <g>
                        <line x1={b.u0 + canopyInset + 0.2} y1={yTop} x2={b.u0 + canopyInset + 0.2} y2={canopyTopY} stroke={spec.frameColor} strokeWidth="0.12" />
                        <line x1={b.u1 - canopyInset - 0.2} y1={yTop} x2={b.u1 - canopyInset - 0.2} y2={canopyTopY} stroke={spec.frameColor} strokeWidth="0.12" />
                        <rect
                          x={b.u0 + canopyInset - 0.22}
                          y={canopyTopY}
                          width={w - canopyInset * 2 + 0.44}
                          height={spec.terraceCanopy === 'pavilion' ? 0.3 : 0.18}
                          fill={spec.accentColor}
                          stroke={spec.frameColor}
                          strokeWidth="0.08"
                        />
                        {spec.terraceCanopy === 'pergola'
                          ? Array.from({ length: Math.max(2, Math.floor((w - canopyInset * 2) / 1.1)) }).map((_, pi, arr) => {
                              const rx = b.u0 + canopyInset + ((w - canopyInset * 2) * (pi + 0.5)) / arr.length;
                              return <rect key={pi} x={rx - 0.06} y={canopyTopY + 0.18} width={0.12} height={0.16} fill={spec.frameColor} />;
                            })
                          : null}
                      </g>
                    )
                  ) : null}
                  {b.roofHeight > 0.05 ? (
                    <g>
                      <rect x={b.u0} y={toY(b.z1 + b.roofHeight)} width={w} height={b.roofHeight} fill={spec.roofColor} stroke="#0f172a" strokeWidth="0.12" />
                      <rect x={b.u0 - 0.12} y={toY(b.z1 + b.roofHeight) - 0.1} width={w + 0.24} height={0.13} fill="#334155" stroke="#0f172a" strokeWidth="0.06" />
                      {showShadows && !isSection ? (
                        <rect x={b.u0} y={yTop} width={w} height={0.28} fill="#0f172a" fillOpacity="0.14" />
                      ) : null}
                    </g>
                  ) : null}
                </>
              )}
            </g>
          );
        })}

        {/* 出屋面楼梯间塔楼 + 屋顶百叶设备屏风 */}
        {proj.roofBulkheads.map((bh) => {
          const w = bh.u1 - bh.u0;
          const h = bh.z1 - bh.z0;
          return (
            <g key={bh.id}>
              <rect x={bh.u0} y={toY(bh.z1)} width={w} height={h} fill={isSection ? '#e2e8f0' : spec.exteriorWallColor} stroke="#0f172a" strokeWidth="0.11" />
              <rect x={bh.u0 - 0.1} y={toY(bh.z1) - 0.08} width={w + 0.2} height={0.1} fill={spec.roofColor} stroke="#0f172a" strokeWidth="0.05" />
              <rect x={bh.u0 + w * 0.28} y={toY(bh.z0 + 1.9)} width={Math.min(0.95, w * 0.4)} height={1.9} fill={spec.accentColor} fillOpacity="0.55" stroke={spec.frameColor} strokeWidth="0.05" />
              {/* 邻近百叶设备围挡 */}
              <rect x={bh.u1 + 0.3} y={toY(bh.z0 + 1.55)} width={1.9} height={1.55} fill="#cbd5e1" fillOpacity="0.7" stroke="#475569" strokeWidth="0.06" />
              {[0.3, 0.6, 0.9, 1.2].map((oz) => (
                <line key={oz} x1={bh.u1 + 0.35} y1={toY(bh.z0 + oz)} x2={bh.u1 + 2.15} y2={toY(bh.z0 + oz)} stroke="#475569" strokeWidth="0.04" />
              ))}
            </g>
          );
        })}
      </g>

      {/* 04 门窗洞口 */}
      <g id="05_Openings_门窗投影">
        {visibleOpenings.map((op) => (
          <DetailedOpening key={op.id} op={op} toY={toY} spec={spec} showShadows={showShadows && !isSection} />
        ))}
      </g>

      {/* 05 立面遮阳与韵律构件（自动避开首层主入口门洞） */}
      {!isSection && spec.shadingStyle !== 'none' ? (
        <g id="04_Shading_立面分格遮阳" pointerEvents="none">
          {proj.blocks.map((b) => {
            const step = Math.max(0.8, spec.moduleM);
            if (spec.shadingStyle === 'louver-v' || spec.shadingStyle === 'fin') {
              const xs: number[] = [];
              for (let u = b.u0 + step; u < b.u1 - 0.15; u += step) xs.push(u);
              const fw = spec.shadingStyle === 'fin' ? 0.14 : 0.07;
              return (
                <g key={b.id}>
                  {xs.map((u, idx) => {
                    const hitsDoor = visibleOpenings.find(
                      (o) => o.kind === 'door' && u >= o.u0 - 0.12 && u <= o.u1 + 0.12,
                    );
                    const finBotZ = hitsDoor ? Math.max(b.z0, hitsDoor.z1 + 0.12) : b.z0;
                    const finH = Math.max(0, b.z1 - finBotZ);
                    if (finH < 0.2) return null;
                    return (
                      <g key={idx}>
                        {showShadows ? (
                          <rect x={u + fw / 2} y={toY(b.z1)} width={spec.shadingStyle === 'fin' ? 0.14 : 0.07} height={finH} fill="#0f172a" fillOpacity="0.11" />
                        ) : null}
                        <rect x={u - fw / 2} y={toY(b.z1)} width={fw} height={finH} fill={spec.accentColor} stroke={spec.frameColor} strokeOpacity="0.45" strokeWidth="0.025" />
                      </g>
                    );
                  })}
                </g>
              );
            }
            return (
              <g key={b.id}>
                {proj.levels
                  .filter((lv) => lv.elev > b.z0 && lv.elev <= b.z1 + 0.05)
                  .map((lv) => {
                    const overhang = spec.shadingStyle === 'eave' ? 0.54 : 0.18;
                    const slabH = spec.shadingStyle === 'eave' ? 0.28 : 0.15;
                    return (
                      <g key={lv.floor}>
                        {showShadows ? (
                          <rect x={b.u0 - overhang + 0.12} y={toY(lv.elev) + slabH - 0.12} width={b.u1 - b.u0 + overhang * 2 - 0.12} height={0.28} fill="#0f172a" fillOpacity="0.13" />
                        ) : null}
                        <rect
                          x={b.u0 - overhang}
                          y={toY(lv.elev) - 0.14}
                          width={b.u1 - b.u0 + overhang * 2}
                          height={slabH}
                          fill={spec.accentColor}
                          stroke="#1e293b"
                          strokeWidth="0.05"
                        />
                        {spec.shadingStyle === 'louver-h' ? (
                          <line x1={b.u0 - overhang * 0.6} y1={toY(lv.elev) - 0.42} x2={b.u1 + overhang * 0.6} y2={toY(lv.elev) - 0.42} stroke={spec.accentColor} strokeWidth="0.08" />
                        ) : null}
                      </g>
                    );
                  })}
              </g>
            );
          })}
        </g>
      ) : null}

      {/* 06 施工级剖面：剖切外墙/屋面保温/楼板下挂梁/吊顶虚线/基础垫层/锯齿踏步楼梯 */}
      {isSection ? (
        <g id="06_Section_剖切楼板楼梯">
          {proj.blocks.map((b) => (
            <g key={`sec_${b.id}`}>
              {b.isCut ? (
                <>
                  <rect x={b.u0} y={toY(b.z1)} width={0.28} height={b.z1 - b.z0} fill="#1e293b" />
                  <rect x={b.u1 - 0.28} y={toY(b.z1)} width={0.28} height={b.z1 - b.z0} fill="#1e293b" />
                  <rect x={b.u0 - 0.28} y={groundY} width={0.84} height={0.54} fill="url(#elev-section-hatch)" stroke="#0f172a" strokeWidth="0.08" />
                  <rect x={b.u1 - 0.56} y={groundY} width={0.84} height={0.54} fill="url(#elev-section-hatch)" stroke="#0f172a" strokeWidth="0.08" />
                  {/* 屋面结构板 + 保温找坡层 */}
                  <rect x={b.u0} y={toY(b.z1) - 0.08} width={b.u1 - b.u0} height={0.28} fill="url(#elev-section-hatch)" stroke="#0f172a" strokeWidth="0.1" />
                  <rect x={b.u0 + 0.14} y={toY(b.z1) - 0.26} width={Math.max(0.5, b.u1 - b.u0 - 0.28)} height={0.18} fill="url(#elev-insul-hatch)" stroke="#475569" strokeWidth="0.05" />
                </>
              ) : null}
              {proj.levels
                .filter((lv) => lv.elev > b.z0 + 0.1 && lv.elev < b.z1 - 0.1)
                .map((lv) => (
                  <g key={`${b.id}_${lv.floor}`}>
                    <rect x={b.u0} y={toY(lv.elev)} width={b.u1 - b.u0} height={0.24} fill="url(#elev-section-hatch)" stroke="#0f172a" strokeWidth="0.09" />
                    {/* 室内吊顶控制虚线 */}
                    <line x1={b.u0 + 0.3} y1={toY(lv.elev) + 0.48} x2={b.u1 - 0.3} y2={toY(lv.elev) + 0.48} stroke="#64748b" strokeWidth="0.04" strokeDasharray="0.35 0.18" />
                    {/* 柱跨下挂结构梁 */}
                    {proj.gridLines
                      .filter((g) => g.u > b.u0 + 0.6 && g.u < b.u1 - 0.6)
                      .map((g) => (
                        <rect key={g.id} x={g.u - 0.16} y={toY(lv.elev) + 0.24} width={0.32} height={0.42} fill="#334155" stroke="#0f172a" strokeWidth="0.05" />
                      ))}
                    {/* 室内标高字样 */}
                    <text x={b.u0 + 0.85} y={toY(lv.elev) - 0.18} fontSize="0.44" fill="#334155" fontWeight="600">
                      {lv.label} +{lv.elev.toFixed(2)}
                    </text>
                  </g>
                ))}
            </g>
          ))}
          {proj.stairs.map((st) => {
            const stepH = (st.z1 - st.z0) / Math.max(1, st.flights);
            return (
              <g key={st.id}>
                <rect x={st.u0} y={toY(st.z1)} width={st.u1 - st.u0} height={st.z1 - st.z0} fill="#e2e8f0" fillOpacity="0.38" stroke="#475569" strokeWidth="0.08" />
                {Array.from({ length: st.flights }).map((_, i) => {
                  const za = st.z0 + i * stepH;
                  const zb = za + stepH;
                  const goingRight = i % 2 === 0;
                  const x1 = goingRight ? st.u0 : st.u1;
                  const x2 = goingRight ? st.u1 : st.u0;
                  return (
                    <g key={i}>
                      <path
                        d={buildSawtoothPath(x1, toY(za), x2, toY(zb), 8, 0.14)}
                        fill="#cbd5e1"
                        stroke="#0f172a"
                        strokeWidth="0.09"
                      />
                      <line x1={x1} y1={toY(za + 0.92)} x2={x2} y2={toY(zb + 0.92)} stroke="#334155" strokeWidth="0.055" />
                      {i < st.flights - 1 ? (
                        <rect x={st.u0} y={toY(zb)} width={st.u1 - st.u0} height={0.16} fill="#334155" />
                      ) : null}
                    </g>
                  );
                })}
              </g>
            );
          })}
        </g>
      ) : null}

      {/* 右侧构造与主材引出标注 */}
      {calloutItems.length > 0 ? (
        <g id="08_Callouts_构造标注" pointerEvents="none">
          {calloutItems.map((item) => {
            const cy = toY(item.z);
            return (
              <g key={item.idx}>
                <line x1={item.u} y1={cy} x2={calloutLabelX - 0.25} y2={cy} stroke="#475569" strokeWidth="0.045" strokeDasharray="0.22 0.12" />
                <circle cx={item.u} cy={cy} r="0.14" fill="#ffffff" stroke="#0f172a" strokeWidth="0.06" />
                <text x={calloutLabelX} y={cy + 0.18} fontSize="0.54" fill="#0f172a" fontWeight="600">
                  {item.idx} {item.label}
                </text>
              </g>
            );
          })}
        </g>
      ) : null}

      {/* 前景人物尺度配景 */}
      {showEntourage && !isSection && frontBlock ? (
        <g id="07_Entourage_Figures" pointerEvents="none">
          <EntouragePerson
            x={entryCandidate ? (entryCandidate.u0 + entryCandidate.u1) / 2 - 1.15 : frontBlock.u0 + 2.2}
            groundY={groundY}
          />
          <EntouragePerson
            x={entryCandidate ? (entryCandidate.u0 + entryCandidate.u1) / 2 + 1.4 : frontBlock.u0 + 3.05}
            groundY={groundY}
            scale={0.94}
          />
          <EntouragePerson x={frontBlock.u1 - 2.4} groundY={groundY} scale={0.98} />
        </g>
      ) : null}

      {/* 00 室外地坪粗实线 ±0.000 + 图签角标 */}
      <g id="00_Ground_地坪">
        <line
          x1={proj.minU - padLeft * 0.85}
          y1={groundY}
          x2={proj.maxU + Math.min(padRight, 6.2)}
          y2={groundY}
          stroke="#0f172a"
          strokeWidth="0.24"
        />
        <text
          x={proj.maxU + Math.min(padRight - 0.6, 5.6)}
          y={groundY + 2.5}
          textAnchor="end"
          fontSize="0.52"
          fill="#0f172a"
          fontWeight="700"
        >
          {viewMeta.code}
        </text>
        <text
          x={proj.maxU + Math.min(padRight - 0.6, 5.6)}
          y={groundY + 3.12}
          textAnchor="end"
          fontSize="0.4"
          fill="#64748b"
        >
          {spec.presetName} · H={proj.maxHeightM.toFixed(2)}m
        </text>
      </g>
    </svg>
  );
}
