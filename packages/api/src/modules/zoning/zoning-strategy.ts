import { ZONE_PALETTE, type Zone } from '@archai/core';

export type ZoningStrategyKey =
  | 'auto'
  | 'rule'
  | 'brief'
  | 'atrium'
  | 'courtyard'
  | 'linear'
  | 'cluster'
  | 'campus';

type ZoneKind = Zone['kind'];

interface BriefProgramItem {
  name: string;
  area: number;
  count: number;
  floors: number;
  kind: ZoneKind;
}

interface DebateDecisionSummary {
  direction: string;
  resolution: string;
  spacePrinciples: string[];
  hardConstraints: string[];
}

export const STRATEGY_LABELS: Record<ZoningStrategyKey, string> = {
  auto: '自动承接',
  rule: '规则排布',
  brief: '任务书精准排布',
  atrium: '中庭串联',
  courtyard: '院落围合',
  linear: '沿街带状',
  cluster: '聚落街巷（留白）',
  campus: '错落院落（不规则）',
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function inferKind(name: string, category?: string): ZoneKind {
  const s = `${name} ${category ?? ''}`;
  if (/广场|庭院|院落|绿地|景观|花园|室外|屋顶平台/.test(s)) return 'plaza';
  if (/中庭|大厅|共享|门厅|走廊|交通|连廊/.test(s)) return 'circulation';
  if (/设备|机房|后勤|停车|仓库|卫生间|辅助|办公|管理/.test(s)) return 'support';
  return 'volume';
}

function inferFloors(name: string, kind: string, rawFloors: number): number {
  if (kind === 'plaza' || kind === 'landscape') return 0;
  if (Number.isFinite(rawFloors) && rawFloors >= 1) return Math.min(20, Math.round(rawFloors));
  if (/中庭|大厅|报告厅|剧场|展厅/.test(name)) return 2;
  if (/办公|教室|研究|阅览|住宿|酒店/.test(name)) return 3;
  return 2;
}

function extractBriefPrograms(siteData: Record<string, unknown>): BriefProgramItem[] {
  const spec = siteData.brief_spec;
  if (!spec || typeof spec !== 'object') return [];
  const raw = (spec as Record<string, unknown>).programs;
  if (!Array.isArray(raw)) return [];
  const out: BriefProgramItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = String(rec.name ?? '').trim().slice(0, 28);
    if (!name) continue;
    const count = Math.max(1, Math.min(20, Math.round(Number(rec.count) || 1)));
    const rawArea = Number(rec.area) || 0;
    const area = rawArea > 0 ? rawArea : 240;
    const kind = inferKind(name, typeof rec.category === 'string' ? rec.category : undefined);
    const floors = inferFloors(name, kind, Number(rec.floors) || 0);
    out.push({ name, area, count, floors, kind });
  }
  return out.slice(0, 12);
}

function extractDebateDecisions(siteData: Record<string, unknown>): DebateDecisionSummary[] {
  const raw = siteData.debateDecisions;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
    .slice(0, 3)
    .map((d) => ({
      direction: String(d.direction ?? '').trim(),
      resolution: String(d.resolution ?? '').trim(),
      spacePrinciples: Array.isArray(d.spacePrinciples)
        ? d.spacePrinciples.map((x) => String(x ?? '').trim()).filter(Boolean)
        : [],
      hardConstraints: Array.isArray(d.hardConstraints)
        ? d.hardConstraints.map((x) => String(x ?? '').trim()).filter(Boolean)
        : [],
    }));
}

/** 将一组矩形项按权重零重叠平铺在目标箱体 [bx, by, bw, bh]（0-100 归一化坐标）内，保留明确道路/步道间距。 */
function packStripRows(
  items: {
    id: string;
    label: string;
    kind: ZoneKind;
    floors: number;
    weight: number;
    targetArea: number;
    note: string;
  }[],
  box: { x: number; y: number; w: number; h: number },
  siteArea: number,
  colorOffset = 0,
  gap = 3.2,
): Zone[] {
  if (items.length === 0 || box.w <= 1 || box.h <= 1) return [];
  const rows = items.length <= 3 ? 1 : items.length <= 6 ? 2 : 3;
  const effGap = Math.min(gap, Math.min(box.w, box.h) * 0.14);
  const perRow = Math.ceil(items.length / rows);
  const buckets: typeof items[] = [];
  for (let i = 0; i < items.length; i += perRow) {
    buckets.push(items.slice(i, i + perRow));
  }
  const rowWeights = buckets.map((b) => b.reduce((s, it) => s + Math.max(10, it.weight), 0));
  const totalRowWeight = rowWeights.reduce((s, w) => s + w, 0) || 1;
  const usableH = Math.max(4, box.h - effGap * (buckets.length - 1));

  const zones: Zone[] = [];
  let cursorY = box.y;
  let colorIdx = colorOffset;

  for (let r = 0; r < buckets.length; r += 1) {
    const bucket = buckets[r]!;
    const rowH =
      r === buckets.length - 1
        ? Math.max(4, box.y + box.h - cursorY)
        : Math.max(6, (rowWeights[r]! / totalRowWeight) * usableH);
    const usableW = Math.max(4, box.w - effGap * (bucket.length - 1));
    const bucketWeight = bucket.reduce((s, it) => s + Math.max(10, it.weight), 0) || 1;

    let cursorX = box.x;
    for (let c = 0; c < bucket.length; c += 1) {
      const it = bucket[c]!;
      const cellW =
        c === bucket.length - 1
          ? Math.max(4, box.x + box.w - cursorX)
          : Math.max(6, (Math.max(10, it.weight) / bucketWeight) * usableW);
      const area = Math.round(((cellW * rowH) / 10000) * siteArea * 10) / 10;
      zones.push({
        id: it.id,
        label: it.label,
        kind: it.kind,
        floors: it.floors,
        weight: Math.round(it.targetArea),
        x: round2(cursorX),
        y: round2(cursorY),
        w: round2(cellW),
        h: round2(rowH),
        area,
        color: ZONE_PALETTE[colorIdx % ZONE_PALETTE.length]!,
        note: it.note,
      });
      colorIdx += 1;
      cursorX += cellW + effGap;
    }
    cursorY += rowH + effGap;
  }

  return zones;
}

function polyAreaPct(poly: readonly { x: number; y: number }[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function makeLPolygon(
  x: number,
  y: number,
  w: number,
  h: number,
  corner: 'se' | 'sw' | 'ne' | 'nw',
): { x: number; y: number }[] {
  const cx = round2(w * 0.44);
  const cy = round2(h * 0.46);
  const rx = round2(x + w);
  const by = round2(y + h);
  if (corner === 'se') {
    return [
      { x: round2(x), y: round2(y) },
      { x: rx, y: round2(y) },
      { x: rx, y: round2(by - cy) },
      { x: round2(rx - cx), y: round2(by - cy) },
      { x: round2(rx - cx), y: by },
      { x: round2(x), y: by },
    ];
  }
  if (corner === 'sw') {
    return [
      { x: round2(x), y: round2(y) },
      { x: rx, y: round2(y) },
      { x: rx, y: by },
      { x: round2(x + cx), y: by },
      { x: round2(x + cx), y: round2(by - cy) },
      { x: round2(x), y: round2(by - cy) },
    ];
  }
  if (corner === 'ne') {
    return [
      { x: round2(x), y: round2(y) },
      { x: round2(rx - cx), y: round2(y) },
      { x: round2(rx - cx), y: round2(y + cy) },
      { x: rx, y: round2(y + cy) },
      { x: rx, y: by },
      { x: round2(x), y: by },
    ];
  }
  return [
    { x: round2(x + cx), y: round2(y) },
    { x: rx, y: round2(y) },
    { x: rx, y: by },
    { x: round2(x), y: by },
    { x: round2(x), y: round2(y + cy) },
    { x: round2(x + cx), y: round2(y + cy) },
  ];
}

function makeChamferPolygon(x: number, y: number, w: number, h: number): { x: number; y: number }[] {
  const cutX = round2(Math.min(w, h) * 0.28);
  const cutY = round2(Math.min(w, h) * 0.28);
  return [
    { x: round2(x), y: round2(y) },
    { x: round2(x + w), y: round2(y) },
    { x: round2(x + w), y: round2(y + h - cutY) },
    { x: round2(x + w - cutX), y: round2(y + h) },
    { x: round2(x), y: round2(y + h) },
  ];
}

function inferAutoStrategy(decisions: readonly DebateDecisionSummary[]): ZoningStrategyKey {
  const joined = decisions
    .map((d) => `${d.direction} ${d.resolution} ${d.spacePrinciples.join(' ')}`)
    .join(' ');
  if (/中庭|共享大厅|通高/.test(joined)) return 'atrium';
  if (/院落|内院|围合|庭院/.test(joined)) return 'courtyard';
  if (/沿街|架空|带状|线性/.test(joined)) return 'linear';
  return 'brief';
}

/**
 * 基于阶段 2 结构化任务书（brief_spec.programs）与阶段 4 已锁决策单生成平面分区。
 * 当没有结构化任务书且策略为 auto/rule 时返回 null，交回 @archai/core planZones() 保证旧契约完全一致。
 */
export function buildStrategicZones(params: {
  strategy: string | undefined;
  siteArea: number;
  siteData: Record<string, unknown>;
  fallbackZones?: Zone[];
}): {
  zones: Zone[];
  analysis: string;
  strategyKey: ZoningStrategyKey;
  programBindings: Record<string, string[]>;
} | null {
  const rawStrat = String(params.strategy ?? 'auto').toLowerCase() as ZoningStrategyKey;
  const strategyInput: ZoningStrategyKey = [
    'auto',
    'rule',
    'brief',
    'atrium',
    'courtyard',
    'linear',
    'cluster',
    'campus',
  ].includes(rawStrat)
    ? rawStrat
    : 'auto';

  const programs = extractBriefPrograms(params.siteData);
  const decisions = extractDebateDecisions(params.siteData);

  if (strategyInput === 'rule') return null;
  if (strategyInput === 'auto' && programs.length < 2) return null;

  const resolvedStrategy: ZoningStrategyKey =
    strategyInput === 'auto' ? inferAutoStrategy(decisions) : strategyInput;

  // 若用户主动选了 atrium/courtyard/linear 但尚未录入结构化任务书，用 fallbackZones 里的功能项重新排布
  const programBindings: Record<string, string[]> = {};
  const seedItems =
    programs.length > 0
      ? programs.map((p, idx) => {
          const id = `prog-${idx + 1}`;
          programBindings[p.name] = [...(programBindings[p.name] ?? []), id];
          return {
            id,
            label: p.count > 1 ? `${p.name}×${p.count}` : p.name,
            kind: p.kind,
            floors: p.floors,
            weight: p.area / Math.max(1, p.floors || 1),
            targetArea: p.area,
            note: `任务书目标 ${Math.round(p.area)} ㎡${p.floors > 0 ? `（约 ${p.floors}F）` : ''}`,
          };
        })
      : (params.fallbackZones ?? []).map((z, idx) => ({
          id: z.id || `z-${idx + 1}`,
          label: z.label,
          kind: z.kind,
          floors: z.floors,
          weight: Math.max(60, z.area),
          targetArea: Math.max(60, z.area),
          note: z.note || '',
        }));

  if (seedItems.length === 0) return null;

  const pad = 7;
  const inner = { x: pad, y: pad, w: 100 - pad * 2, h: 100 - pad * 2 };
  let zones: Zone[];

  if (resolvedStrategy === 'cluster' || resolvedStrategy === 'campus') {
    // 聚落街巷 / 错落院落：刻意留出 45–60% 开放场地（街巷、前场广场、退界道路与绿院），
    // 并对主力体块使用 L 形/切角多边形打破僵硬矩形拼盘。
    const isCampus = resolvedStrategy === 'campus';
    const slots = isCampus
      ? [
          { x: 7, y: 7, w: 38, h: 38, shape: 'l-se' as const },
          { x: 54, y: 11, w: 34, h: 28, shape: 'chamfer' as const },
          { x: 11, y: 54, w: 28, h: 28, shape: 'rect' as const },
          { x: 48, y: 50, w: 38, h: 34, shape: 'l-nw' as const },
        ]
      : [
          { x: 8, y: 8, w: 34, h: 30, shape: 'l-se' as const },
          { x: 52, y: 10, w: 34, h: 24, shape: 'rect' as const },
          { x: 10, y: 48, w: 28, h: 26, shape: 'chamfer' as const },
          { x: 48, y: 46, w: 36, h: 28, shape: 'rect' as const },
          { x: 24, y: 80, w: 24, h: 12, shape: 'rect' as const },
          { x: 58, y: 80, w: 24, h: 12, shape: 'rect' as const },
        ];

    zones = [];
    seedItems.slice(0, slots.length).forEach((item, idx) => {
      const slot = slots[idx]!;
      const polygon =
        slot.shape === 'l-se'
          ? makeLPolygon(slot.x, slot.y, slot.w, slot.h, 'se')
          : slot.shape === 'l-nw'
            ? makeLPolygon(slot.x, slot.y, slot.w, slot.h, 'nw')
            : slot.shape === 'chamfer'
              ? makeChamferPolygon(slot.x, slot.y, slot.w, slot.h)
              : undefined;
      const areaPct = polygon ? polyAreaPct(polygon) : slot.w * slot.h;
      zones.push({
        id: item.id,
        label: item.label,
        kind: item.kind,
        floors: item.floors,
        weight: Math.round(item.targetArea),
        x: slot.x,
        y: slot.y,
        w: slot.w,
        h: slot.h,
        ...(polygon ? { polygon } : {}),
        area: Math.round((areaPct / 10000) * params.siteArea * 10) / 10,
        color: ZONE_PALETTE[idx % ZONE_PALETTE.length]!,
        note: `${item.note}${polygon ? '（不规则平面轮廓）' : ''} · 保留街巷与开放留白`,
      });
    });

    // 若功能超过槽位数，在底部广场带以紧凑间距排布剩余项，保证绝不重叠
    if (seedItems.length > slots.length) {
      const extras = seedItems.slice(slots.length);
      zones.push(
        ...packStripRows(extras, { x: 8, y: 80, w: 84, h: 12 }, params.siteArea, slots.length, 3.0),
      );
    }
    // 聚落模式南侧补充一处明确前场口袋广场，强调街道界面留白
    if (!isCampus && seedItems.length <= 4) {
      const plazaBox = { x: 26, y: 81, w: 48, h: 11 };
      zones.push({
        id: 'open-forecourt',
        label: '街角前场广场',
        kind: 'plaza',
        floors: 0,
        weight: Math.round(((plazaBox.w * plazaBox.h) / 10000) * params.siteArea),
        ...plazaBox,
        area: Math.round(((plazaBox.w * plazaBox.h) / 10000) * params.siteArea * 10) / 10,
        color: '#e6d9b4',
        note: '开放集散前场与步行街巷节点',
      });
    }
  } else if (resolvedStrategy === 'atrium' || resolvedStrategy === 'courtyard') {
    const isCourtyard = resolvedStrategy === 'courtyard';
    const coreW = 26;
    const coreH = 26;
    const coreX = round2(50 - coreW / 2);
    const coreY = round2(50 - coreH / 2);
    const coreArea = Math.round(((coreW * coreH) / 10000) * params.siteArea * 10) / 10;

    const coreZone: Zone = {
      id: isCourtyard ? 'core-courtyard' : 'core-atrium',
      label: isCourtyard ? '中心内院' : '共享中庭',
      kind: isCourtyard ? 'plaza' : 'circulation',
      floors: isCourtyard ? 0 : 2,
      weight: coreArea,
      x: coreX,
      y: coreY,
      w: coreW,
      h: coreH,
      area: coreArea,
      color: isCourtyard ? '#cfe3cf' : '#e6d7b9',
      note: isCourtyard ? '院落围合核心开放空间' : '中庭串联核心公共枢纽',
    };

    // 将其余功能分配到上、下、左、右四条围合带，留出明确步行通廊间距（4.0%）
    const gap = 4.0;
    const topH = coreY - inner.y - gap;
    const botY = coreY + coreH + gap;
    const botH = inner.y + inner.h - botY;
    const leftW = coreX - inner.x - gap;
    const rightX = coreX + coreW + gap;
    const rightW = inner.x + inner.w - rightX;

    const northItems: typeof seedItems = [];
    const southItems: typeof seedItems = [];
    const westItems: typeof seedItems = [];
    const eastItems: typeof seedItems = [];

    seedItems.forEach((item, idx) => {
      const mod = idx % 4;
      if (mod === 0) southItems.push(item);
      else if (mod === 1) northItems.push(item);
      else if (mod === 2) westItems.push(item);
      else eastItems.push(item);
    });

    zones = [
      coreZone,
      ...packStripRows(northItems, { x: inner.x, y: inner.y, w: inner.w, h: topH }, params.siteArea, 0, 3.6),
      ...packStripRows(southItems, { x: inner.x, y: botY, w: inner.w, h: botH }, params.siteArea, 2, 3.6),
      ...packStripRows(westItems, { x: inner.x, y: coreY, w: leftW, h: coreH }, params.siteArea, 4, 3.6),
      ...packStripRows(eastItems, { x: rightX, y: coreY, w: rightW, h: coreH }, params.siteArea, 6, 3.6),
    ];
  } else if (resolvedStrategy === 'linear') {
    // 沿街带状：公共/展示靠南侧主街，静谧/后勤靠北侧，中间留出宽敞线性通廊
    const streetFront = seedItems.filter((it) => it.kind === 'circulation' || it.kind === 'plaza' || /展|商|咖|厅|公共/.test(it.label));
    const backBelt = seedItems.filter((it) => !streetFront.includes(it));
    const frontList = streetFront.length > 0 ? streetFront : seedItems.slice(0, Math.ceil(seedItems.length / 2));
    const rearList = streetFront.length > 0 ? backBelt : seedItems.slice(Math.ceil(seedItems.length / 2));

    const spineH = 8;
    const rearH = Math.round((inner.h - spineH - 8) * 0.54);
    const spineY = inner.y + rearH + 4;
    const frontY = spineY + spineH + 4;
    const frontH = inner.y + inner.h - frontY;
    const spineArea = Math.round(((inner.w * spineH) / 10000) * params.siteArea * 10) / 10;

    const spineZone: Zone = {
      id: 'linear-spine',
      label: '线性公共连廊',
      kind: 'circulation',
      floors: 1,
      weight: spineArea,
      x: inner.x,
      y: round2(spineY),
      w: inner.w,
      h: spineH,
      area: spineArea,
      color: '#e6d7b9',
      note: '串联南北沿街界面与后区静谧空间的水平动线脊柱',
    };

    zones = [
      ...packStripRows(rearList, { x: inner.x, y: inner.y, w: inner.w, h: rearH }, params.siteArea, 0, 3.6),
      spineZone,
      ...packStripRows(frontList, { x: inner.x, y: frontY, w: inner.w, h: frontH }, params.siteArea, 3, 3.6),
    ];
  } else {
    // 任务书精准排布：留出周边退界道路与功能间距，避免满铺
    zones = packStripRows(seedItems, inner, params.siteArea, 0, 3.8);
  }

  const parts: string[] = [
    `布局策略：${STRATEGY_LABELS[resolvedStrategy]}（共 ${zones.length} 个功能区）`,
  ];
  if (programs.length > 0) {
    parts.push(`已直接承接阶段 2 任务书 ${programs.length} 项结构化功能面积`);
  }
  if (decisions.length > 0) {
    const first = decisions[0]!;
    const hints = [...first.spacePrinciples, ...first.hardConstraints].slice(0, 2).join('；');
    parts.push(`已带入阶段 4 锁定决策「${first.direction || '主方向'}」${hints ? `（${hints}）` : ''}`);
  }

  return {
    zones,
    analysis: `${parts.join('。')}。`,
    strategyKey: resolvedStrategy,
    programBindings,
  };
}
