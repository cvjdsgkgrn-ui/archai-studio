// 2D 平面图 GB/T 50104 符号绘制组件（结构柱与门窗图例）
import {
  OPENING_KIND_META,
  type PlanColumn,
  type PlanOpening,
  type PlanStair,
  type PlanWall,
} from '../../../lib/floor-plan-model.js';

/** 按 GB/T 50104 绘制双线墙体轮廓与剖切填充（避免 strokeLinecap 造成的转角凸刺）。 */
export function renderWallSegment2D(
  seg: { x1: number; y1: number; x2: number; y2: number },
  wall: PlanWall,
  status: 'cut' | 'below-cut',
  isSelected: boolean,
  key: number,
) {
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const len = Math.hypot(dx, dy);
  if (len < 0.04) return null;

  const halfT = Math.max(0.11, wall.thicknessMm / 2000);
  const nx = (-dy / len) * halfT;
  const ny = (dx / len) * halfT;
  const pts = [
    `${(seg.x1 + nx).toFixed(3)},${(seg.y1 + ny).toFixed(3)}`,
    `${(seg.x2 + nx).toFixed(3)},${(seg.y2 + ny).toFixed(3)}`,
    `${(seg.x2 - nx).toFixed(3)},${(seg.y2 - ny).toFixed(3)}`,
    `${(seg.x1 - nx).toFixed(3)},${(seg.y1 - ny).toFixed(3)}`,
  ].join(' ');

  if (status === 'below-cut' || wall.kind === 'dwarf') {
    return (
      <polygon
        key={key}
        points={pts}
        fill={isSelected ? '#dbeafe' : '#f8fafc'}
        stroke={isSelected ? '#2563eb' : '#94a3b8'}
        strokeWidth={0.07}
        strokeDasharray="0.28 0.16"
      />
    );
  }

  if (wall.kind === 'glass') {
    const mullionCount = Math.max(0, Math.floor(len / 1.35) - 1);
    return (
      <g key={key}>
        <polygon
          points={pts}
          fill="#e0f2fe"
          stroke={isSelected ? '#2563eb' : '#1e293b'}
          strokeWidth={isSelected ? 0.12 : 0.06}
        />
        <line
          x1={seg.x1 + nx * 0.25}
          y1={seg.y1 + ny * 0.25}
          x2={seg.x2 + nx * 0.25}
          y2={seg.y2 + ny * 0.25}
          stroke={isSelected ? '#1d4ed8' : '#0284c7'}
          strokeWidth={0.032}
        />
        <line
          x1={seg.x1 - nx * 0.25}
          y1={seg.y1 - ny * 0.25}
          x2={seg.x2 - nx * 0.25}
          y2={seg.y2 - ny * 0.25}
          stroke={isSelected ? '#1d4ed8' : '#0284c7'}
          strokeWidth={0.032}
        />
        {Array.from({ length: mullionCount }).map((_, idx) => {
          const t = (idx + 1) / (mullionCount + 1);
          const mx = seg.x1 + dx * t;
          const my = seg.y1 + dy * t;
          return (
            <line
              key={idx}
              x1={mx - nx}
              y1={my - ny}
              x2={mx + nx}
              y2={my + ny}
              stroke={isSelected ? '#1d4ed8' : '#334155'}
              strokeWidth={0.06}
            />
          );
        })}
      </g>
    );
  }

  if (wall.kind === 'timber-glass') {
    const finCount = Math.max(0, Math.floor(len / 1.05) - 1);
    return (
      <g key={key}>
        <polygon
          points={pts}
          fill="#fef3c7"
          stroke={isSelected ? '#2563eb' : '#78350f'}
          strokeWidth={isSelected ? 0.12 : 0.065}
        />
        <line
          x1={seg.x1}
          y1={seg.y1}
          x2={seg.x2}
          y2={seg.y2}
          stroke={isSelected ? '#1d4ed8' : '#0ea5e9'}
          strokeWidth={Math.max(0.05, halfT * 0.72)}
        />
        {Array.from({ length: finCount }).map((_, idx) => {
          const t = (idx + 1) / (finCount + 1);
          const mx = seg.x1 + dx * t;
          const my = seg.y1 + dy * t;
          return (
            <line
              key={idx}
              x1={mx - nx * 1.18}
              y1={my - ny * 1.18}
              x2={mx + nx * 1.18}
              y2={my + ny * 1.18}
              stroke={isSelected ? '#1d4ed8' : '#92400e'}
              strokeWidth={0.08}
            />
          );
        })}
      </g>
    );
  }

  const fill = isSelected
    ? '#93c5fd'
    : wall.kind === 'shear'
      ? '#0f172a'
      : wall.kind === 'bearing'
        ? '#334155'
        : '#f1f5f9';
  const stroke = isSelected
    ? '#1d4ed8'
    : wall.kind === 'partition'
      ? '#334155'
      : '#0f172a';
  return (
    <polygon
      key={key}
      points={pts}
      fill={fill}
      stroke={stroke}
      strokeWidth={isSelected ? 0.11 : wall.kind === 'partition' ? 0.06 : 0.08}
      strokeLinejoin="miter"
    />
  );
}

/** 按 GB/T 50104 绘制双跑 / 剪刀梯的行走方向折线与起止箭头。 */
export function renderStairWalkArrow2D(
  stair: PlanStair,
  mode: 'start' | 'middle' | 'top' | 'single',
) {
  if (stair.kind === 'spiral' || stair.kind === 'curved') return null;
  const halfW = stair.width / 2;
  const halfD = stair.depth / 2;
  const landD = Math.min(1.0, Math.max(0.35, stair.depth * 0.22));
  const lx = -halfW * 0.5;
  const rx = halfW * 0.5;
  const yBot = halfD - landD * 0.78;
  const yTop = -halfD + landD * 0.78;

  if (mode === 'top') {
    return (
      <g stroke="#0f172a" strokeWidth={0.07} fill="none" pointerEvents="none">
        <polyline points={`${lx},${yTop} ${lx},${yBot} ${rx},${yBot} ${rx},${yTop}`} />
        <polygon points={`${rx},${yTop - 0.15} ${rx - 0.2},${yTop + 0.25} ${rx + 0.2},${yTop + 0.25}`} fill="#0f172a" stroke="none" />
        <circle cx={lx} cy={yTop} r={0.14} fill="#0f172a" stroke="none" />
      </g>
    );
  }

  return (
    <g stroke="#0f172a" strokeWidth={0.07} fill="none" pointerEvents="none">
      <polyline points={`${lx},${yBot} ${lx},${yTop} ${rx},${yTop} ${rx},${yBot}`} />
      <polygon points={`${rx},${yBot + 0.15} ${rx - 0.2},${yBot - 0.25} ${rx + 0.2},${yBot - 0.25}`} fill="#0f172a" stroke="none" />
      <circle cx={lx} cy={yBot} r={0.14} fill="#0f172a" stroke="none" />
    </g>
  );
}

export function renderColumnSymbol(col: PlanColumn, isSelected: boolean, cutRatio: number) {
  const w = Math.max(0.45, col.widthMm / 1000);
  const d = Math.max(0.45, col.depthMm / 1000);
  const fill = isSelected ? '#2563eb' : '#0f172a';
  const stroke = isSelected ? '#1d4ed8' : '#0f172a';

  if (col.shape === 'round') {
    const r = Math.max(w, d) / 2;
    return <circle cx={0} cy={0} r={r} fill={fill} stroke={stroke} strokeWidth={0.08} />;
  }

  if (col.shape === 'l-shape') {
    const arm = Math.max(0.22, w * 0.42);
    const pts = [
      `${-w / 2},${-d / 2}`,
      `${w / 2},${-d / 2}`,
      `${w / 2},${-d / 2 + arm}`,
      `${-w / 2 + arm},${-d / 2 + arm}`,
      `${-w / 2 + arm},${d / 2}`,
      `${-w / 2},${d / 2}`,
    ].join(' ');
    return <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={0.08} />;
  }

  if (col.shape === 't-shape') {
    const arm = Math.max(0.22, w * 0.36);
    const pts = [
      `${-w / 2},${-d / 2}`,
      `${w / 2},${-d / 2}`,
      `${w / 2},${-d / 2 + arm}`,
      `${arm / 2},${-d / 2 + arm}`,
      `${arm / 2},${d / 2}`,
      `${-arm / 2},${d / 2}`,
      `${-arm / 2},${-d / 2 + arm}`,
      `${-w / 2},${-d / 2 + arm}`,
    ].join(' ');
    return <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={0.08} />;
  }

  if (col.shape === 'slanted') {
    const dx = Number(col.slantDx ?? 0.9);
    const dy = Number(col.slantDy ?? 0.4);
    const cx = dx * cutRatio;
    const cy = dy * cutRatio;
    return (
      <g>
        <rect
          x={-w / 2}
          y={-d / 2}
          width={w}
          height={d}
          fill="none"
          stroke={stroke}
          strokeWidth={0.08}
          strokeDasharray="0.18 0.12"
        />
        <line x1={0} y1={0} x2={dx} y2={dy} stroke="#d97706" strokeWidth={0.1} />
        <circle cx={dx} cy={dy} r={0.14} fill="#d97706" />
        <rect
          x={cx - w / 2}
          y={cy - d / 2}
          width={w}
          height={d}
          fill={isSelected ? '#2563eb' : '#b45309'}
          stroke={stroke}
          strokeWidth={0.08}
        />
      </g>
    );
  }

  if (col.shape === 'tie') {
    const dx = Number(col.slantDx ?? 1.2);
    const dy = Number(col.slantDy ?? 0);
    return (
      <g>
        <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={fill} stroke={stroke} strokeWidth={0.08} />
        <line
          x1={0}
          y1={0}
          x2={dx}
          y2={dy}
          stroke="#0284c7"
          strokeWidth={0.12}
          strokeDasharray="0.28 0.14"
        />
        <circle cx={dx} cy={dy} r={0.22} fill="#e0f2fe" stroke="#0284c7" strokeWidth={0.1} />
      </g>
    );
  }

  return (
    <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={fill} stroke={stroke} strokeWidth={0.08} />
  );
}

/** 按 GB/T 50104 绘制门窗图例（门开启扇弧线 / 推拉门 / 三线窗 / 高窗虚线） */
export function renderOpeningSymbol(
  op: PlanOpening,
  wall: PlanWall,
  status: 'cut' | 'above-cut',
  isSelected: boolean,
) {
  const half = op.widthM / 2;
  const thick = Math.max(0.22, wall.thicknessMm / 1000);
  const stroke = isSelected ? '#2563eb' : status === 'above-cut' ? '#64748b' : '#0f172a';
  const dir = op.swingDir;

  if (status === 'above-cut') {
    return (
      <g>
        <rect
          x={-half}
          y={-thick / 2}
          width={op.widthM}
          height={thick}
          fill="none"
          stroke={stroke}
          strokeWidth={0.08}
          strokeDasharray="0.22 0.14"
        />
        <text x={0} y={-thick / 2 - 0.2} textAnchor="middle" fontSize="0.52" fill="#64748b">
          高窗
        </text>
      </g>
    );
  }

  const meta = OPENING_KIND_META[op.kind];
  if (meta.category === 'window') {
    return (
      <g>
        <rect
          x={-half}
          y={-thick / 2}
          width={op.widthM}
          height={thick}
          fill="#e0f2fe"
          stroke={stroke}
          strokeWidth={0.08}
        />
        <line x1={-half} y1={0} x2={half} y2={0} stroke="#0284c7" strokeWidth={0.09} />
        <line
          x1={-half}
          y1={-thick * 0.24}
          x2={half}
          y2={-thick * 0.24}
          stroke="#0284c7"
          strokeWidth={0.04}
        />
        <line
          x1={-half}
          y1={thick * 0.24}
          x2={half}
          y2={thick * 0.24}
          stroke="#0284c7"
          strokeWidth={0.04}
        />
      </g>
    );
  }

  if (op.kind === 'sliding-door') {
    return (
      <g>
        <rect x={-half} y={-thick / 2} width={op.widthM} height={thick} fill="#ffffff" stroke="none" />
        <line x1={-half} y1={-0.06} x2={0.1} y2={-0.06} stroke={stroke} strokeWidth={0.1} />
        <line x1={-0.1} y1={0.06} x2={half} y2={0.06} stroke={stroke} strokeWidth={0.1} />
      </g>
    );
  }

  if (op.kind === 'double-door') {
    const r = half;
    return (
      <g>
        <rect x={-half} y={-thick / 2} width={op.widthM} height={thick} fill="#ffffff" stroke="none" />
        <line x1={-half} y1={0} x2={-half} y2={dir * r} stroke={stroke} strokeWidth={0.11} />
        <path
          d={`M ${-half} ${dir * r} A ${r} ${r} 0 0 ${dir > 0 ? 0 : 1} 0 0`}
          fill="none"
          stroke={stroke}
          strokeWidth={0.06}
          strokeDasharray="0.18 0.12"
        />
        <line x1={half} y1={0} x2={half} y2={dir * r} stroke={stroke} strokeWidth={0.11} />
        <path
          d={`M ${half} ${dir * r} A ${r} ${r} 0 0 ${dir > 0 ? 1 : 0} 0 0`}
          fill="none"
          stroke={stroke}
          strokeWidth={0.06}
          strokeDasharray="0.18 0.12"
        />
      </g>
    );
  }

  const r = op.widthM;
  return (
    <g>
      <rect x={-half} y={-thick / 2} width={op.widthM} height={thick} fill="#ffffff" stroke="none" />
      <line x1={-half} y1={0} x2={-half} y2={dir * r} stroke={stroke} strokeWidth={0.11} />
      <path
        d={`M ${-half} ${dir * r} A ${r} ${r} 0 0 ${dir > 0 ? 0 : 1} ${half} 0`}
        fill="none"
        stroke={stroke}
        strokeWidth={0.06}
        strokeDasharray="0.18 0.12"
      />
    </g>
  );
}
