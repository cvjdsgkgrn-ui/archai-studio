// 剖面图：拿一条切线与体块求交，画出「切到的部分」与「看到的部分」。
// 数据来源全在现有模型里：每层楼面标高（levels.ts）、每层轮廓（insets）、总高、埋深。
// 取舍见 docs/adr/0009-section.md。
import { round } from '../schemas/common.js';
import { levelsOf } from './levels.js';
import { footprintOf, type MassingBlock } from './massing.js';
import type { XY } from '../site/geometry.js';

export const SECTION_DIRECTIONS = [
  { key: 'ns', label: '南北向剖面', axis: 'x', note: '沿 x 切线，看 y-z 平面：能看高差与退台' },
  { key: 'ew', label: '东西向剖面', axis: 'z', note: '沿 z 切线，看 x-z 平面：能看长边与进深' },
] as const;

export type SectionDirection = 'ns' | 'ew';

export interface SectionSite {
  width?: number;
  depth?: number;
  vertical?: { drop?: number; lowSide?: string } | null;
}

export interface SectionCut {
  direction: string;
  axis: string;
  at: number;
  blocksHit?: number;
  auto?: boolean;
}

/**
 * 默认切线：不是死取中心——中心常常正好落在体块之间的缝里，切完发现漏了最主要的块。
 * 改成「扫一遍候选位置，取穿过体块最宽的那条」；打平时取更靠近中心的。
 */
export function defaultCut(
  site: SectionSite,
  direction: string = 'ns',
  blocks: readonly MassingBlock[] = [],
): SectionCut {
  const axis = direction === 'ew' ? 'z' : 'x';
  const span = axis === 'x' ? Number(site?.width) || 0 : Number(site?.depth) || 0;
  const mid = span / 2;
  if (!blocks.length || !span) return { direction, axis, at: round(mid, 1) };

  // 候选：所有体块边界的 1/2、1/4 处，加上中心点。粗一点够用，不必穷举。
  const candidates = new Set<number>([mid]);
  for (const b of blocks) {
    const min = axis === 'x' ? Number(b.ox) || 0 : Number(b.oy) || 0;
    const size = axis === 'x' ? Number(b.mW) || 0 : Number(b.mD) || 0;
    for (const t of [0.25, 0.5, 0.75]) candidates.add(min + size * t);
  }

  let best = { at: mid, score: -1, blocks: 0 };
  for (const at of candidates) {
    if (at < 0 || at > span) continue;
    let score = 0;
    let count = 0;
    for (const b of blocks) {
      const min = axis === 'x' ? Number(b.ox) || 0 : Number(b.oy) || 0;
      const size = axis === 'x' ? Number(b.mW) || 0 : Number(b.mD) || 0;
      if (at < min || at > min + size) continue;
      // 穿过的「宽度」取离两侧的较小距离：越靠中间越像一条像样的剖面
      score += Math.min(at - min, min + size - at);
      count += 1;
    }
    // 穿过块数优先，其次总深度，再次靠近中心
    const key = count * 1e6 + score * 1e3 + (100 - Math.abs(at - mid));
    if (key > best.score) best = { at, score: key, blocks: count };
  }
  return { direction, axis, at: round(best.at, 1), blocksHit: best.blocks, auto: true };
}

interface SlabHit {
  innerMin: number;
  innerMax: number;
  innerSize: number;
  cutWidth: number;
}

/** 扫描线求交：计算切线（x = at 或 y = at）穿过任意简单多边形（含 L/U 形）的所有实体区间。 */
function intersectPolygonWithCut(
  poly: readonly XY[],
  axis: string,
  at: number,
): { min: number; max: number }[] {
  const hits: number[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i += 1) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    if (axis === 'x') {
      if ((a.x <= at && b.x > at) || (b.x <= at && a.x > at)) {
        const t = (at - a.x) / (b.x - a.x);
        hits.push(a.y + t * (b.y - a.y));
      }
    } else if ((a.y <= at && b.y > at) || (b.y <= at && a.y > at)) {
      const t = (at - a.y) / (b.y - a.y);
      hits.push(a.x + t * (b.x - a.x));
    }
  }
  hits.sort((u, v) => u - v);
  const spans: { min: number; max: number }[] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) {
    const lo = hits[i]!;
    const hi = hits[i + 1]!;
    if (hi - lo > 1e-4) spans.push({ min: lo, max: hi });
  }
  return spans;
}

/**
 * 一个体块在某层被切线切到的全部实体区间（矩形最多 1 段，U 形/凹多边形可切出多段）。
 * 切线在 x 上 → 切面内量的是 z（进深），法向是 x。
 */
function slabsAt(block: MassingBlock, index: number, cut: SectionCut): SlabHit[] {
  const fp = footprintOf(block, index);
  if (fp.polygon && fp.polygon.length >= 3) {
    const spans = intersectPolygonWithCut(fp.polygon, cut.axis, cut.at);
    const cutWidth =
      cut.axis === 'x'
        ? Math.max(0, Math.min(cut.at - fp.ox, fp.ox + fp.w - cut.at))
        : Math.max(0, Math.min(cut.at - fp.oy, fp.oy + fp.d - cut.at));
    return spans.map((s) => ({
      innerMin: s.min,
      innerMax: s.max,
      innerSize: s.max - s.min,
      cutWidth,
    }));
  }
  // 半开区间：切线正好落在两块公共边界上时只算左边那块。
  // 用闭区间会让相邻两块在缝上一齐被判「切到」，剖面里凭空多出重叠的一块。
  if (cut.axis === 'x') {
    if (cut.at < fp.ox || cut.at >= fp.ox + fp.w) return [];
    return [
      {
        innerMin: fp.oy,
        innerMax: fp.oy + fp.d,
        innerSize: fp.d,
        cutWidth: Math.min(cut.at - fp.ox, fp.ox + fp.w - cut.at),
      },
    ];
  }
  if (cut.at < fp.oy || cut.at >= fp.oy + fp.d) return [];
  return [
    {
      innerMin: fp.ox,
      innerMax: fp.ox + fp.w,
      innerSize: fp.w,
      cutWidth: Math.min(cut.at - fp.oy, fp.oy + fp.d - cut.at),
    },
  ];
}

export interface SectionSlice {
  blockId: string;
  blockLabel: string;
  floor: number;
  x0: number;
  x1: number;
  width: number;
  bottom: number;
  top: number;
  height: number;
  label: string;
  levelKind: string;
  embedDepth: number;
  netHeight: number;
  setback: boolean;
}

export interface SectionBlockSlices {
  blockId: string;
  label: string;
  kind: string;
  slices: SectionSlice[];
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  baseElev: number;
  _footprint: unknown;
}

/** 把体块切成「逐层的矩形序列」，每个矩形 = 一层被切到的部分。 */
export function sliceBlocks(
  blocks: readonly MassingBlock[],
  site: SectionSite,
  cut: SectionCut,
): SectionBlockSlices[] {
  const out: SectionBlockSlices[] = [];
  for (const block of blocks) {
    const levels = levelsOf(block, site);
    const slices: SectionSlice[] = [];
    for (const floor of levels) {
      const hits = slabsAt(block, floor.index, cut);
      if (!hits.length) continue;
      const insets = block.insets?.[floor.index];
      const hasSetback = insets ? Object.values(insets).some((v) => Number(v) > 0.01) : false;
      for (const hit of hits) {
        slices.push({
          blockId: block.id,
          blockLabel: block.label,
          floor: floor.index + 1,
          x0: round(hit.innerMin, 2),
          x1: round(hit.innerMax, 2),
          width: round(hit.innerSize, 2),
          bottom: round(floor.elevation, 2),
          top: round(floor.top, 2),
          height: round(floor.height, 2),
          label: floor.label,
          // ⚠️ 旧实现的 bug（照抄，未修）：levelsOf 返回的字段叫 `level`，
          // 旧 section.mjs 读的是 `floor.levelKind`，所以这里永远是 undefined。
          // 搬迁阶段先保持字节/字段一致；修它要单独一次变更 + 回归，
          // 否则「搬迁」和「改行为」混在一起，出问题分不清是谁引起的。
          levelKind: (floor as unknown as { levelKind?: string }).levelKind as string,
          embedDepth: floor.embedDepth,
          netHeight: floor.netHeight,
          setback: hasSetback,
        });
      }
    }
    if (slices.length) {
      const footprint = { ...block, ...footprintOf(block, 0) };
      out.push({
        blockId: block.id,
        label: block.label,
        kind: block.kind,
        slices,
        x0: round(Math.min(...slices.map((s) => s.x0)), 2),
        x1: round(Math.max(...slices.map((s) => s.x1)), 2),
        top: round(Math.max(...slices.map((s) => s.top)), 2),
        bottom: round(Math.min(...slices.map((s) => s.bottom)), 2),
        baseElev: round(Number(block.baseElev) || 0, 2),
        _footprint: footprint,
      });
    }
  }
  return out;
}

export interface GroundSegment {
  x0: number;
  x1: number;
  y?: number;
  y0?: number;
  y1?: number;
}

export interface GroundProfile {
  segments: GroundSegment[];
  drop: number;
  lowSide: string | null;
  breakAt?: number;
  note?: string;
}

/** 场地竖向：地面线在切面上是一个台阶还是平的。 */
export function groundProfile(site: SectionSite, cut: SectionCut): GroundProfile {
  const vertical = site?.vertical;
  const span = cut.axis === 'x' ? Number(site?.depth) || 0 : Number(site?.width) || 0;
  if (!vertical || !vertical.drop) {
    return { segments: [{ x0: 0, x1: span, y: 0 }], drop: 0, lowSide: null };
  }
  const drop = Number(vertical.drop) || 0;
  const lowAtEnd = ['south', 'east'].includes(String(vertical.lowSide || 'south'));
  // 高差画成「两级平台 + 一段竖直挡土」，不是一条斜线：
  // 斜线读起来像整个场地是斜面，建筑落在斜面上显然不对。
  // 挡土位置取靠低侧 1/3 处——任务书只说「有高差」，不给界线，所以图上注明是示意。
  const breakAt = round(lowAtEnd ? span * 0.66 : span * 0.34, 2);
  const lowY = -drop;
  const highY = 0;
  return {
    drop,
    lowSide: vertical.lowSide || null,
    breakAt,
    segments: lowAtEnd
      ? [
          { x0: 0, x1: breakAt, y: lowY },
          { x0: breakAt, x1: breakAt, y0: lowY, y1: highY },
          { x0: breakAt, x1: span, y: highY },
        ]
      : [
          { x0: 0, x1: breakAt, y: highY },
          { x0: breakAt, x1: breakAt, y0: highY, y1: lowY },
          { x0: breakAt, x1: span, y: lowY },
        ],
    note: '挡土位置为示意（任务书未给界线）',
  };
}

export function pickDirection(site: SectionSite, blocks: readonly MassingBlock[] = []): string {
  let best = { key: 'ns', count: -1 };
  for (const item of SECTION_DIRECTIONS) {
    const cut = defaultCut(site, item.key, blocks);
    const count = blocks.filter((b) => {
      const min = cut.axis === 'x' ? Number(b.ox) || 0 : Number(b.oy) || 0;
      const size = cut.axis === 'x' ? Number(b.mW) || 0 : Number(b.mD) || 0;
      return cut.at >= min && cut.at <= min + size;
    }).length;
    if (count > best.count) best = { key: item.key, count };
  }
  return best.key;
}

function blockColor(kind: string): string {
  if (kind === 'support') return '#d8cbb6';
  if (kind === 'volume') return '#c3ccd4';
  return '#cfd6d1';
}

function escapeXml(text: unknown): string {
  return String(text || '').replace(/[<>&"']/g, (c) => {
    const map: Record<string, string> = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' };
    return map[c] ?? c;
  });
}

export interface SectionResult {
  svg: string;
  direction: string;
  cut: SectionCut;
  span: number;
  range: { minY: number; maxY: number };
  sliced: { blockId: string; label: string; floors: number; top: number; bottom: number }[];
  floating: { label: string; floor: number; gap: number }[];
  missed: { blockId: string; label: string }[];
}

export function buildSection(
  blocks: readonly MassingBlock[],
  site: SectionSite,
  name = '剖面',
  options: { direction?: string; cut?: SectionCut } = {},
): SectionResult {
  const direction = SECTION_DIRECTIONS.some((d) => d.key === options.direction)
    ? (options.direction as string)
    : pickDirection(site, blocks);
  const cut = options.cut ?? defaultCut(site, direction, blocks);
  const slices = sliceBlocks(blocks, site, cut);
  const ground = groundProfile(site, cut);

  const W = 960;
  const H = 560;
  const margin = { l: 78, r: 64, t: 76, b: 92 };
  const areaW = W - margin.l - margin.r;
  const areaH = H - margin.t - margin.b;

  // 切面内水平范围 = 场地的另一个维度
  const span = cut.axis === 'x' ? Number(site?.depth) || 0 : Number(site?.width) || 0;
  // 竖向范围：切到的体块的顶与底，再并上地面线。
  // 别用固定的 -4.5 兜底——没有地下体块时那会留出一大片空白。
  const tops = slices.map((b) => b.top);
  const bottoms = slices.map((b) => b.bottom);
  const maxTop = Math.max(6, ...tops, 0);
  const minBottom = Math.min(0, ...bottoms, -(ground.drop || 0));
  const vPad = Math.max(1.5, (maxTop - minBottom) * 0.08);
  const vMin = minBottom - vPad;
  const vMax = maxTop + vPad;

  const scale = Math.min(areaW / Math.max(1, span), areaH / Math.max(1, vMax - vMin));
  const drawW = span * scale;
  const drawH = (vMax - vMin) * scale;
  const ox = margin.l + (areaW - drawW) / 2;
  const oy = margin.t + (areaH - drawH) / 2;

  const px = (x: number): number => ox + x * scale;
  const py = (y: number): number => oy + (vMax - y) * scale;

  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#fbf8f1"/>`);

  // 米制标尺（水平）
  const stepX = span <= 30 ? 5 : span <= 60 ? 10 : 20;
  const gridLines: string[] = [];
  const labels: string[] = [];
  for (let g = 0; g <= span + 0.01; g += stepX) {
    const x = px(g);
    gridLines.push(
      `<line x1="${x.toFixed(1)}" y1="${oy.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(oy + drawH).toFixed(1)}"/>`,
    );
    labels.push(
      `<text x="${x.toFixed(1)}" y="${(oy + drawH + 16).toFixed(1)}" text-anchor="middle" font-size="10" fill="#6f6b5f">${g}</text>`,
    );
  }
  parts.push(`<g stroke="#e3ddcc" stroke-width="0.6">${gridLines.join('')}</g>`);

  // 标高线（竖向）：±0.000 与其他楼面
  const elevLines: string[] = [];
  const elevLabels: string[] = [];
  const allElevs = [
    ...new Set([0, ...slices.flatMap((b) => b.slices.flatMap((s) => [s.bottom, s.top]))]),
  ].sort((a, b) => b - a);
  for (const e of allElevs) {
    const y = py(e);
    elevLines.push(
      `<line x1="${ox.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(ox + drawW).toFixed(1)}" y2="${y.toFixed(1)}"/>`,
    );
    elevLabels.push(
      `<text x="${(ox - 8).toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="#6f6b5f">${e === 0 ? '±0.000' : (e > 0 ? '+' : '') + e.toFixed(2)}</text>`,
    );
  }
  parts.push(`<g stroke="#e3ddcc" stroke-width="0.6" stroke-dasharray="3 3">${elevLines.join('')}</g>`);

  // 场地地面线：有高差时画台阶，没有就是一条水平线
  const groundPts: [number, number][] = [];
  for (const seg of ground.segments) {
    if (seg.y0 !== undefined) {
      groundPts.push([seg.x0, seg.y0], [seg.x1, seg.y1!]);
    } else {
      groundPts.push([seg.x0, seg.y!], [seg.x1, seg.y!]);
    }
  }
  if (groundPts.length) {
    const path = groundPts
      .map(([x, y], i) => `${i ? 'L' : 'M'}${px(x).toFixed(1)},${py(y).toFixed(1)}`)
      .join(' ');
    parts.push(`<path d="${path}" fill="none" stroke="#8b8578" stroke-width="2"/>`);
    if (ground.drop) {
      const midX = px(span / 2);
      const lowY = py(Math.min(0, -(ground.drop || 0)));
      parts.push(
        `<text x="${midX.toFixed(1)}" y="${(lowY + 18).toFixed(1)}" text-anchor="middle" font-size="10" fill="#8b8578">场地高差约 ${ground.drop} m</text>`,
      );
    }
  }

  // 体块：切到的画实心 + 斜线，没切到的不知道，所以只画切到的。
  const PT = 8;
  for (const block of slices) {
    const color = blockColor(block.kind);
    for (const s of block.slices) {
      const x0 = px(s.x0);
      const x1 = px(s.x1);
      const y0 = py(s.top);
      const y1 = py(s.bottom);
      const under = s.bottom < 0;
      parts.push(
        `<rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${Math.max(1, x1 - x0).toFixed(1)}" height="${Math.max(1, y1 - y0).toFixed(1)}" fill="${color}" fill-opacity="${under ? 0.5 : 0.85}" stroke="#3a3a33" stroke-width="1"/>`,
      );
      // 被切开的部分用斜线（剖面标准画法）
      parts.push(
        `<rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${Math.max(1, x1 - x0).toFixed(1)}" height="${Math.max(1, y1 - y0).toFixed(1)}" fill="url(#hatch)" opacity="0.5"/>`,
      );
      if (x1 - x0 > 54) {
        parts.push(
          `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${((y0 + y1) / 2 + 3.5).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#23231f">${escapeXml(block.label)}</text>`,
        );
        if (y1 - y0 > 30) {
          // 标「切面内宽度」而不是块的总宽：剖面图上量到的是这条切线上看到的范围。
          parts.push(
            `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${((y0 + y1) / 2 + 15).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#5b564a">切面内 ${s.width.toFixed(1)} m</text>`,
          );
        }
      }
      // 退台层标一下
      if (s.setback && y1 - y0 > 22) {
        parts.push(
          `<text x="${(x1 - 4).toFixed(1)}" y="${(y0 + 11).toFixed(1)}" text-anchor="end" font-size="8" fill="#a8402f">退</text>`,
        );
      }
    }
  }

  // 悬空提示：块底面（±0.000）高于该处地面时，图上如实指出——这是数据层面的问题，
  // 不是画图问题：体块的 baseElev 是统一的，而场地有高差，至少有一侧会悬空。
  const groundAt = (x: number): number => {
    if (!ground.segments?.length) return 0;
    for (const seg of ground.segments) {
      if (seg.y !== undefined && x >= seg.x0 - 0.01 && x <= seg.x1 + 0.01) return seg.y;
    }
    // 落在竖直挡土段上：取两侧较低的那个，保守
    return Math.min(...ground.segments.filter((seg) => seg.y !== undefined).map((seg) => seg.y!));
  };
  const floating: { label: string; floor: number; gap: number }[] = [];
  for (const block of slices) {
    // 只看最底层：上面的楼层本来就在地面之上，拿它跟地面比是错的。
    const lowest = block.slices.reduce((a, b) => (b.bottom < a.bottom ? b : a), block.slices[0]!);
    const gh = groundAt((lowest.x0 + lowest.x1) / 2);
    if (lowest.bottom > gh + 0.05) {
      floating.push({ label: block.label, floor: lowest.floor, gap: round(lowest.bottom - gh, 2) });
    }
  }
  if (floating.length) {
    const worst = floating.reduce((a, b) => (b.gap > a.gap ? b : a));
    parts.push(
      `<text x="${margin.l}" y="${H - 34}" font-size="10.5" fill="#a8402f">注意：${floating.length} 层的楼面高于该处地面，最大 ${worst.gap} m（${escapeXml(worst.label)} 第 ${worst.floor} 层）——体块基准标高统一，场地有高差时会有一侧悬空。</text>`,
    );
  }

  // 切线位置与外框
  parts.push(
    `<rect x="${ox.toFixed(1)}" y="${oy.toFixed(1)}" width="${drawW.toFixed(1)}" height="${drawH.toFixed(1)}" fill="none" stroke="#d9d3c3" stroke-width="1"/>`,
  );
  parts.push(`<g font-size="10" fill="#6f6b5f">${labels.join('')}${elevLabels.join('')}</g>`);

  const dirLabel = SECTION_DIRECTIONS.find((d) => d.key === direction)!.label;
  const axisName = cut.axis === 'x' ? 'x' : 'z';
  parts.push(
    `<text x="${margin.l}" y="30" font-size="14" font-weight="600" fill="#23231f">${escapeXml(name)} · ${dirLabel}</text>`,
  );
  parts.push(
    `<text x="${margin.l}" y="50" font-size="11" fill="#6f6b5f">切线 ${axisName} = ${cut.at} m\u3000切面内跨度 ${span} m\u3000竖向 ${round(vMin, 1)}–${round(vMax, 1)} m</text>`,
  );
  parts.push(
    `<text x="${margin.l}" y="${H - 14}" font-size="10" fill="#8b8578">斜线为切到的实体；未切到的体块不画。标高单位 m，±0.000 为基准。</text>`,
  );

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${escapeXml(name)} ${dirLabel}">`,
    '<defs>',
    `<pattern id="hatch" width="${PT}" height="${PT}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">`,
    '<line x1="0" y1="0" x2="0" y2="8" stroke="#3a3a33" stroke-width="0.8"/>',
    '</pattern>',
    '</defs>',
    ...parts,
    '</svg>',
  ].join('\n');

  return {
    svg,
    direction,
    cut,
    span,
    range: { minY: round(vMin, 2), maxY: round(vMax, 2) },
    // 给导出/测试用：切到了哪些块、每块几层
    sliced: slices.map((b) => ({
      blockId: b.blockId,
      label: b.label,
      floors: b.slices.length,
      top: b.top,
      bottom: b.bottom,
    })),
    floating,
    missed: blocks
      .filter((b) => !slices.some((s) => s.blockId === b.id))
      .map((b) => ({ blockId: b.id, label: b.label })),
  };
}
