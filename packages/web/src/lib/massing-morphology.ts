/**
 * 形体草模雕塑与设计目标校核纯函数（无 Three.js 依赖，便于单元测试与 ⌘Z 撤销）。
 *
 * 所有形体操作严格落在 @archai/core Block 的几何真源内（polygon / insets / heights / baseElev / roof / rotDeg），
 * 因此 3D 视口、OBJ / DXF / IFC / Rhino .3dm 导出与第 7 阶段深化回校完全同源。
 */
import type { LiveMassingMetrics } from './massing-edit.js';
import type { MassingBlock } from './types.js';

export type MorphologyPresetId = 'terrace' | 'cantilever' | 'pitched' | 'courtyard' | 'biophilic' | 'organic';

export interface MorphologyPresetInfo {
  id: MorphologyPresetId;
  label: string;
  desc: string;
}

export const MORPHOLOGY_PRESETS: readonly MorphologyPresetInfo[] = [
  { id: 'terrace', label: '南向阶梯退台', desc: '逐层南向退台形成露台与采光梯级' },
  { id: 'cantilever', label: '架空错动悬挑', desc: '首层挑高 + 局部架空 + 顶层出挑' },
  { id: 'pitched', label: '坡屋顶聚落', desc: '主次坡屋顶组合 + 轻微轴线偏转' },
  { id: 'courtyard', label: '切角围合广场', desc: '主体转角切角退让，形成入口广场界面' },
  { id: 'biophilic', label: '绿色呼吸建筑', desc: '退台空中花园 + U形通风内院 + 错层 + 遮阳格栅' },
  { id: 'organic', label: '流线异形地标', desc: '椭圆有机主楼 + 圆角流线副楼 + 错动悬挑' },
];

type Inset = { n: number; s: number; e: number; w: number };

const ZERO_INSET: Inset = { n: 0, s: 0, e: 0, w: 0 };

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function normalizedInsets(block: MassingBlock): Inset[] {
  const existing = block.insets ?? [];
  return Array.from({ length: block.layers }, (_, i) => ({
    n: Number(existing[i]?.n) || 0,
    s: Number(existing[i]?.s) || 0,
    e: Number(existing[i]?.e) || 0,
    w: Number(existing[i]?.w) || 0,
  }));
}

function normalizedHeights(block: MassingBlock): number[] {
  const fallback = clamp(Number(block.floorH) || 3.6, 2.2, 8);
  return Array.from({ length: block.layers }, (_, i) => {
    const h = Number(block.heights?.[i]);
    return Number.isFinite(h) && h >= 2.2 ? clamp(round2(h), 2.2, 8) : fallback;
  });
}

/**
 * 平面切角：在矩形体块四角切出 45° 斜面（8 顶点多边形）；
 * 若当前已经是 8 顶点切角状态，再点一次恢复标准矩形，方便来回试探。
 */
export function chamferBlock(block: MassingBlock, ratio = 0.2): MassingBlock {
  if (block.polygon && block.polygon.length === 8) {
    const { polygon: _drop, ...rest } = block;
    return rest;
  }
  const c = round2(clamp(Math.min(block.mW, block.mD) * ratio, 1.2, Math.min(block.mW, block.mD) * 0.35));
  const x0 = round2(block.ox);
  const y0 = round2(block.oy);
  const x1 = round2(block.ox + block.mW);
  const y1 = round2(block.oy + block.mD);
  return {
    ...block,
    polygon: [
      { x: round2(x0 + c), y: y0 },
      { x: round2(x1 - c), y: y0 },
      { x: x1, y: round2(y0 + c) },
      { x: x1, y: round2(y1 - c) },
      { x: round2(x1 - c), y: y1 },
      { x: round2(x0 + c), y: y1 },
      { x: x0, y: round2(y1 - c) },
      { x: x0, y: round2(y0 + c) },
    ],
  };
}

/**
 * L 形凹口挖空：在体块东南角切出 6 顶点 L 形入口/内院凹口；
 * 若已是 6 顶点 L 形则恢复标准矩形。
 */
export function carveLShapeBlock(block: MassingBlock, cutRatio = 0.42): MassingBlock {
  if (block.polygon && block.polygon.length === 6) {
    const { polygon: _drop, ...rest } = block;
    return rest;
  }
  const cw = round2(clamp(block.mW * cutRatio, 2, block.mW - 3));
  const cd = round2(clamp(block.mD * cutRatio, 2, block.mD - 3));
  if (block.mW - cw < 2.5 || block.mD - cd < 2.5) return block;

  const x0 = round2(block.ox);
  const y0 = round2(block.oy);
  const x1 = round2(block.ox + block.mW);
  const y1 = round2(block.oy + block.mD);
  const cutX = round2(x1 - cw);
  const cutY = round2(y1 - cd);

  return {
    ...block,
    polygon: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: cutY },
      { x: cutX, y: cutY },
      { x: cutX, y: y1 },
      { x: x0, y: y1 },
    ],
  };
}

/** 首层挑高切换：在 5.4m 大堂挑高与均等层高间切换，保持上层标准层高不变。 */
export function toggleGroundDoubleHeight(block: MassingBlock): MassingBlock {
  const heights = normalizedHeights(block);
  const upperH = heights.length > 1 ? heights[1]! : clamp(Number(block.floorH) || 3.6, 2.2, 8);
  const isDouble = heights[0]! >= upperH + 1.1;
  const nextGroundH = isDouble ? upperH : round2(clamp(Math.max(5.4, upperH * 1.45), 4.8, 6.6));
  const nextHeights = [nextGroundH, ...heights.slice(1)];
  const totalH = round2(nextHeights.reduce((sum, h) => sum + h, 0));
  return {
    ...block,
    heights: nextHeights,
    floorH: round2(totalH / nextHeights.length),
    mH: totalH,
  };
}

/** 底层架空切换：将 baseElev 在 4.5m（首层架空通透）与 0m（落地）之间切换。 */
export function togglePilotiLift(block: MassingBlock, liftH = 4.5): MassingBlock {
  const isLifted = (Number(block.baseElev) || 0) >= 2;
  return {
    ...block,
    baseElev: isLifted ? 0 : round2(liftH),
    levelId: '',
  };
}

/** 顶部悬挑切换：利用负值 inset 给顶层向南/向东出挑，形成现代形体悬挑。 */
export function toggleTopCantilever(block: MassingBlock, overhang = 2.4): MassingBlock {
  const insets = normalizedInsets(block);
  const topIdx = insets.length - 1;
  if (topIdx < 0) return block;
  const top = insets[topIdx]!;
  const hasCantilever = top.s < -0.5 || top.e < -0.5;
  const safeOverhang = round2(clamp(overhang, 1.2, Math.min(4.5, block.mD * 0.35)));
  const nextInsets = insets.map((row, idx) =>
    idx === topIdx
      ? hasCantilever
        ? { ...ZERO_INSET }
        : { n: 0, s: -safeOverhang, e: -round2(safeOverhang * 0.5), w: 0 }
      : row,
  );
  return {
    ...block,
    insets: nextInsets,
  };
}

/** 单块南向阶梯退台：逐层向南收进形成露台；若已存在退台则一键清零。 */
export function toggleBlockSteppedTerrace(block: MassingBlock, stepPerFloor = 1.6): MassingBlock {
  if (block.layers < 2) return block;
  const insets = normalizedInsets(block);
  const hasTerrace = insets.some((row) => row.s >= 0.8);
  if (hasTerrace) {
    return {
      ...block,
      insets: insets.map(() => ({ ...ZERO_INSET })),
    };
  }
  const maxTotalInset = Math.max(0, block.mD - 4.5);
  const safeStep = Math.min(stepPerFloor, maxTotalInset / Math.max(1, block.layers - 1));
  const nextInsets = insets.map((_, idx) => ({
    n: 0,
    s: round2(idx * safeStep),
    e: 0,
    w: 0,
  }));
  return {
    ...block,
    insets: nextInsets,
  };
}

/** 圆角流线体：将矩形四角平滑倒圆（16 顶点）；再点一次还原矩形。 */
export function roundCornersBlock(block: MassingBlock, radiusRatio = 0.28): MassingBlock {
  if (block.polygon && block.polygon.length === 16 && block.note?.includes('[圆角流线]')) {
    const { polygon: _drop, note, ...rest } = block;
    return { ...rest, note: (note ?? '').replace('[圆角流线]', '').trim() };
  }
  const r = round2(clamp(Math.min(block.mW, block.mD) * radiusRatio, 1.4, Math.min(block.mW, block.mD) * 0.46));
  const x0 = block.ox;
  const y0 = block.oy;
  const x1 = block.ox + block.mW;
  const y1 = block.oy + block.mD;
  const corners: [number, number, number][] = [
    [x1 - r, y0 + r, -Math.PI / 2],
    [x1 - r, y1 - r, 0],
    [x0 + r, y1 - r, Math.PI / 2],
    [x0 + r, y0 + r, Math.PI],
  ];
  const poly: { x: number; y: number }[] = [];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i < 4; i += 1) {
      const a = a0 + (i / 3) * (Math.PI / 2);
      poly.push({
        x: round2(cx + Math.cos(a) * r),
        y: round2(cy + Math.sin(a) * r),
      });
    }
  }
  const baseNote = (block.note ?? '').replace('[椭圆异形]', '').replace('[圆角流线]', '').trim();
  return {
    ...block,
    polygon: poly,
    note: baseNote ? `${baseNote} [圆角流线]` : '[圆角流线]',
  };
}

/** 椭圆异形体：生成带微弱有机起伏的 16 顶点流线地标轮廓；再点一次还原矩形。 */
export function sculptOrganicPodBlock(block: MassingBlock): MassingBlock {
  if (block.polygon && block.polygon.length === 16 && block.note?.includes('[椭圆异形]')) {
    const { polygon: _drop, note, ...rest } = block;
    return { ...rest, note: (note ?? '').replace('[椭圆异形]', '').trim() };
  }
  const cx = block.ox + block.mW / 2;
  const cy = block.oy + block.mD / 2;
  const rx = Math.max(2, block.mW / 2);
  const ry = Math.max(2, block.mD / 2);
  const poly: { x: number; y: number }[] = [];
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    const wave = 1 + 0.08 * Math.sin(a * 3 + 0.4);
    poly.push({
      x: round2(clamp(cx + Math.cos(a) * rx * wave, block.ox, block.ox + block.mW)),
      y: round2(clamp(cy + Math.sin(a) * ry * wave, block.oy, block.oy + block.mD)),
    });
  }
  const baseNote = (block.note ?? '').replace('[圆角流线]', '').replace('[椭圆异形]', '').trim();
  return {
    ...block,
    polygon: poly,
    note: baseNote ? `${baseNote} [椭圆异形]` : '[椭圆异形]',
  };
}

/** U 形呼吸内院：向南敞开凹入生态通风庭院（8 顶点）；再点一次还原矩形。 */
export function sculptCourtyardUBlock(block: MassingBlock): MassingBlock {
  if (block.polygon && block.polygon.length === 8 && block.note?.includes('[U形院]')) {
    const { polygon: _drop, note, ...rest } = block;
    return { ...rest, note: (note ?? '').replace('[U形院]', '').trim() };
  }
  if (block.mW < 9 || block.mD < 7) return block;
  const x0 = round2(block.ox);
  const y0 = round2(block.oy);
  const x1 = round2(block.ox + block.mW);
  const y1 = round2(block.oy + block.mD);
  const wingW = round2(clamp(block.mW * 0.28, 2.8, block.mW * 0.34));
  const courtD = round2(clamp(block.mD * 0.46, 2.6, block.mD - 3.2));
  const baseNote = (block.note ?? '').replace('[U形院]', '').trim();
  return {
    ...block,
    polygon: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: round2(x1 - wingW), y: y1 },
      { x: round2(x1 - wingW), y: round2(y1 - courtD) },
      { x: round2(x0 + wingW), y: round2(y1 - courtD) },
      { x: round2(x0 + wingW), y: y1 },
      { x: x0, y: y1 },
    ],
    note: baseNote ? `${baseNote} [U形院]` : '[U形院]',
  };
}

/** 半层错层切换：将体块 baseElev 在 +1.8m（错层空间）与 0m（平层）间切换。 */
export function toggleSplitLevelBlock(block: MassingBlock, offsetM = 1.8): MassingBlock {
  const cur = Number(block.baseElev) || 0;
  const isSplit = Math.abs(cur - offsetM) < 0.2;
  return {
    ...block,
    baseElev: isSplit ? 0 : round2(offsetM),
    levelId: '',
  };
}

/**
 * 在两块体量之间生成一座架空空中连廊（1 层 support 体量，baseElev = 首层高）。
 * 优先连接用户多选的前两块；否则自动寻找距离最近的两块主体量。
 */
export function createSkybridgeBlock(
  blocks: readonly MassingBlock[],
  selectedIds: readonly string[],
  siteW: number,
  siteD: number,
): MassingBlock | null {
  if (blocks.length < 2) return null;

  let pair: [MassingBlock, MassingBlock] | null = null;
  const selected = blocks.filter((b) => selectedIds.includes(b.id));
  if (selected.length >= 2) {
    pair = [selected[0]!, selected[1]!];
  } else {
    let bestDist = Infinity;
    for (let i = 0; i < blocks.length; i += 1) {
      for (let j = i + 1; j < blocks.length; j += 1) {
        const a = blocks[i]!;
        const b = blocks[j]!;
        const dist = Math.hypot(
          a.ox + a.mW / 2 - (b.ox + b.mW / 2),
          a.oy + a.mD / 2 - (b.oy + b.mD / 2),
        );
        if (dist < bestDist) {
          bestDist = dist;
          pair = [a, b];
        }
      }
    }
  }
  if (!pair) return null;

  const [a, b] = pair;
  const ax = a.ox + a.mW / 2;
  const ay = a.oy + a.mD / 2;
  const bx = b.ox + b.mW / 2;
  const by = b.oy + b.mD / 2;
  const horizontal = Math.abs(bx - ax) >= Math.abs(by - ay);

  let ox: number;
  let oy: number;
  let mW: number;
  let mD: number;

  if (horizontal) {
    const left = ax <= bx ? a : b;
    const right = ax <= bx ? b : a;
    const xStart = Math.max(0, left.ox + left.mW - 1.5);
    const xEnd = Math.min(siteW, right.ox + 1.5);
    mW = round2(clamp(Math.max(4, xEnd - xStart), 4, siteW));
    mD = round2(clamp(4.2, 2.5, siteD));
    ox = round2(clamp(xStart, 0, Math.max(0, siteW - mW)));
    const midY = (ay + by) / 2;
    oy = round2(clamp(midY - mD / 2, 0, Math.max(0, siteD - mD)));
  } else {
    const top = ay <= by ? a : b;
    const bottom = ay <= by ? b : a;
    const yStart = Math.max(0, top.oy + top.mD - 1.5);
    const yEnd = Math.min(siteD, bottom.oy + 1.5);
    mD = round2(clamp(Math.max(4, yEnd - yStart), 4, siteD));
    mW = round2(clamp(4.2, 2.5, siteW));
    oy = round2(clamp(yStart, 0, Math.max(0, siteD - mD)));
    const midX = (ax + bx) / 2;
    ox = round2(clamp(midX - mW / 2, 0, Math.max(0, siteW - mW)));
  }

  const baseElev = round2(clamp(Math.min(a.heights?.[0] ?? a.floorH, b.heights?.[0] ?? b.floorH), 3.2, 6));
  const floorH = 3.6;
  return {
    id: `b_bridge_${Date.now().toString(36)}`,
    label: '空中连廊',
    kind: 'support',
    mW,
    mD,
    ox,
    oy,
    layers: 1,
    floorH,
    heights: [floorH],
    mH: floorH,
    baseElev,
    color: '#93c5fd',
    note: `连接 ${a.label} 与 ${b.label}`,
  };
}

/** 整案形体草模原型一键推敲：对全部体块施加一致的建筑形态语言。 */
export function applySchemePrototype(
  blocks: readonly MassingBlock[],
  preset: MorphologyPresetId,
): MassingBlock[] {
  return blocks.map((b, idx) => {
    const baseClean: MassingBlock = {
      ...b,
      insets: Array.from({ length: b.layers }, () => ({ ...ZERO_INSET })),
      roof: { type: 'flat', height: 2.4 },
    };

    if (preset === 'terrace') {
      if (b.layers >= 2) {
        return toggleBlockSteppedTerrace({ ...baseClean, baseElev: 0, rotDeg: 0 }, 1.6);
      }
      return { ...baseClean, baseElev: 0 };
    }

    if (preset === 'cantilever') {
      let next = baseClean;
      if (idx === 0) {
        next = toggleGroundDoubleHeight(next);
        next = toggleTopCantilever(next, 2.6);
      } else if (idx === 1 && b.layers >= 2) {
        next = { ...next, baseElev: 4.2, levelId: '' };
        next = toggleTopCantilever(next, 2.0);
      } else {
        next = toggleTopCantilever(next, 1.8);
      }
      return next;
    }

    if (preset === 'pitched') {
      const roofType = idx % 2 === 0 ? 'gable' : 'shed';
      const roofH = round2(clamp(Math.min(b.mW, b.mD) * 0.16, 1.8, 4.8));
      const rotDeg = idx === 0 ? 0 : idx % 2 === 1 ? 6 : -6;
      return {
        ...baseClean,
        baseElev: 0,
        rotDeg,
        roof: { type: roofType, height: roofH },
      };
    }

    if (preset === 'biophilic') {
      const palette = ['#86a789', '#a3c4a8', '#c7d9b7'];
      const { polygon: _drop, ...rectBase } = baseClean;
      let next: MassingBlock = {
        ...rectBase,
        note: '',
        baseElev: idx === 1 ? 1.8 : 0,
        rotDeg: idx % 2 === 1 ? 5 : 0,
        color: palette[idx % palette.length]!,
      };
      if (idx === 0 && next.mW >= 9 && next.mD >= 7) {
        next = sculptCourtyardUBlock(next);
      } else {
        next = roundCornersBlock(next, 0.24);
      }
      if (next.layers >= 2) {
        next = toggleBlockSteppedTerrace(next, 1.8);
      }
      return next;
    }

    if (preset === 'organic') {
      const palette = ['#93b7be', '#b8c9d4', '#cbd5e1'];
      const { polygon: _drop, ...rectBase } = baseClean;
      let next: MassingBlock = {
        ...rectBase,
        note: '',
        baseElev: 0,
        rotDeg: idx === 0 ? 0 : idx % 2 === 1 ? 10 : -8,
        color: palette[idx % palette.length]!,
      };
      next = idx === 0 ? sculptOrganicPodBlock(next) : roundCornersBlock(next, 0.36);
      if (next.layers >= 2) {
        next = toggleTopCantilever(next, 1.8);
      }
      return next;
    }

    // courtyard: 主体转角切角，形成广场退让界面
    const { polygon: _drop, ...rectBase } = baseClean;
    return idx < 2 ? chamferBlock({ ...rectBase, baseElev: 0 }, 0.18) : { ...rectBase, baseElev: 0 };
  });
}

interface DesignTargetItem {
  key: 'maxHeight' | 'far' | 'gfa' | 'density';
  label: string;
  actual: string;
  target: string;
  status: 'ok' | 'warn' | 'fail';
  detail: string;
}

export interface DesignTargetsReport {
  items: DesignTargetItem[];
  debatePrinciples: string[];
  debateConstraints: string[];
  debateRisks: string[];
  failCount: number;
  warnCount: number;
}

function readNum(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function readStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((item) => String(item ?? '').trim()).filter(Boolean);
}

/**
 * 校核当前 3D 草模是否满足第 1/2 阶段硬指标（限高、容积率、任务书目标总建面、密度上限）
 * 以及提取第 4 阶段已锁定的设计决策单供实时对照。
 */
export function evaluateDesignTargets(
  liveMetrics: LiveMassingMetrics,
  siteData: Record<string, unknown> | undefined | null,
): DesignTargetsReport {
  const data = siteData ?? {};
  const items: DesignTargetItem[] = [];

  const maxHLimit =
    readNum(data.maxHeight) ??
    readNum(data.heightLimit) ??
    readNum((data.brief_spec as Record<string, unknown> | undefined)?.maxHeight);
  if (maxHLimit !== null) {
    const diff = round2(liveMetrics.maxHeight - maxHLimit);
    items.push({
      key: 'maxHeight',
      label: '建筑限高',
      actual: `${liveMetrics.maxHeight} m`,
      target: `≤ ${maxHLimit} m`,
      status: diff > 0.05 ? 'fail' : diff > -1.5 ? 'warn' : 'ok',
      detail: diff > 0.05 ? `超限高 +${diff} m` : `余量 ${round2(-diff)} m`,
    });
  }

  const farLimit =
    readNum(data.far) ??
    readNum(data.farLimit) ??
    readNum((data.brief_spec as Record<string, unknown> | undefined)?.far);
  if (farLimit !== null) {
    const diff = round2(liveMetrics.far - farLimit);
    items.push({
      key: 'far',
      label: '容积率上限',
      actual: `${liveMetrics.far}`,
      target: `≤ ${farLimit}`,
      status: diff > 0.02 ? 'fail' : diff > -0.1 ? 'warn' : 'ok',
      detail: diff > 0.02 ? `超容积率 +${diff}` : `余量 ${round2(-diff)}`,
    });
  }

  const briefSpec = data.brief_spec as
    | { targetGfa?: unknown; totalGfa?: unknown; programs?: Array<{ area?: unknown }> }
    | undefined;
  let briefTargetGfa = readNum(briefSpec?.targetGfa) ?? readNum(briefSpec?.totalGfa);
  if (briefTargetGfa === null && Array.isArray(briefSpec?.programs)) {
    const sum = briefSpec.programs.reduce((acc, p) => acc + (readNum(p?.area) ?? 0), 0);
    if (sum > 0) briefTargetGfa = Math.round(sum);
  }
  if (briefTargetGfa !== null) {
    const pct = Math.round(((liveMetrics.gfa - briefTargetGfa) / briefTargetGfa) * 100);
    const absPct = Math.abs(pct);
    items.push({
      key: 'gfa',
      label: '任务书建面',
      actual: `${liveMetrics.gfa} ㎡`,
      target: `${briefTargetGfa} ㎡`,
      status: absPct > 15 ? 'fail' : absPct > 8 ? 'warn' : 'ok',
      detail: pct === 0 ? '精准匹配' : `偏差 ${pct > 0 ? '+' : ''}${pct}%`,
    });
  }

  const rawDensityLimit = readNum(data.coverage) ?? readNum(data.densityLimit);
  if (rawDensityLimit !== null) {
    const limitPct = rawDensityLimit <= 1 ? Math.round(rawDensityLimit * 100) : Math.round(rawDensityLimit);
    const actualPct = Math.round(liveMetrics.density * 100);
    const diff = actualPct - limitPct;
    items.push({
      key: 'density',
      label: '建筑密度',
      actual: `${actualPct}%`,
      target: `≤ ${limitPct}%`,
      status: diff > 0 ? 'fail' : diff > -4 ? 'warn' : 'ok',
      detail: diff > 0 ? `超密度 +${diff}%` : `余量 ${-diff}%`,
    });
  }

  const debateDecisions = data.debateDecisions as
    | { spacePrinciples?: unknown; hardConstraints?: unknown; openRisks?: unknown }
    | undefined;

  return {
    items,
    debatePrinciples: readStringArray(debateDecisions?.spacePrinciples),
    debateConstraints: readStringArray(debateDecisions?.hardConstraints),
    debateRisks: readStringArray(debateDecisions?.openRisks),
    failCount: items.filter((i) => i.status === 'fail').length,
    warnCount: items.filter((i) => i.status === 'warn').length,
  };
}
