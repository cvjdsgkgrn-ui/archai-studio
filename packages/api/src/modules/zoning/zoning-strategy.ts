import { ZONE_PALETTE, type Zone } from '@archai/core';

export type ZoningStrategyKey = 'auto' | 'rule' | 'brief' | 'atrium' | 'courtyard' | 'linear';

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

/** 将一组矩形项按权重零重叠平铺在目标箱体 [bx, by, bw, bh]（0-100 归一化坐标）内。 */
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
): Zone[] {
  if (items.length === 0 || box.w <= 1 || box.h <= 1) return [];
  const gap = 1.2;
  const rows = items.length <= 3 ? 1 : items.length <= 6 ? 2 : 3;
  const perRow = Math.ceil(items.length / rows);
  const buckets: typeof items[] = [];
  for (let i = 0; i < items.length; i += perRow) {
    buckets.push(items.slice(i, i + perRow));
  }
  const rowWeights = buckets.map((b) => b.reduce((s, it) => s + Math.max(10, it.weight), 0));
  const totalRowWeight = rowWeights.reduce((s, w) => s + w, 0) || 1;
  const usableH = Math.max(4, box.h - gap * (buckets.length - 1));

  const zones: Zone[] = [];
  let cursorY = box.y;
  let colorIdx = colorOffset;

  for (let r = 0; r < buckets.length; r += 1) {
    const bucket = buckets[r]!;
    const rowH =
      r === buckets.length - 1
        ? Math.max(4, box.y + box.h - cursorY)
        : Math.max(6, (rowWeights[r]! / totalRowWeight) * usableH);
    const usableW = Math.max(4, box.w - gap * (bucket.length - 1));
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
      cursorX += cellW + gap;
    }
    cursorY += rowH + gap;
  }

  return zones;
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
  const strategyInput: ZoningStrategyKey = ['auto', 'rule', 'brief', 'atrium', 'courtyard', 'linear'].includes(rawStrat)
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

  const pad = 5;
  const inner = { x: pad, y: pad, w: 100 - pad * 2, h: 100 - pad * 2 };
  let zones: Zone[];

  if (resolvedStrategy === 'atrium' || resolvedStrategy === 'courtyard') {
    const isCourtyard = resolvedStrategy === 'courtyard';
    const coreW = 28;
    const coreH = 30;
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

    // 将其余功能分配到上、下、左、右四条围合带，保证零重叠
    const gap = 1.5;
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
      ...packStripRows(northItems, { x: inner.x, y: inner.y, w: inner.w, h: topH }, params.siteArea, 0),
      ...packStripRows(southItems, { x: inner.x, y: botY, w: inner.w, h: botH }, params.siteArea, 2),
      ...packStripRows(westItems, { x: inner.x, y: coreY, w: leftW, h: coreH }, params.siteArea, 4),
      ...packStripRows(eastItems, { x: rightX, y: coreY, w: rightW, h: coreH }, params.siteArea, 6),
    ];
  } else if (resolvedStrategy === 'linear') {
    // 沿街带状：公共/展示靠南侧主街，静谧/后勤靠北侧，中间留出线性通廊
    const streetFront = seedItems.filter((it) => it.kind === 'circulation' || it.kind === 'plaza' || /展|商|咖|厅|公共/.test(it.label));
    const backBelt = seedItems.filter((it) => !streetFront.includes(it));
    const frontList = streetFront.length > 0 ? streetFront : seedItems.slice(0, Math.ceil(seedItems.length / 2));
    const rearList = streetFront.length > 0 ? backBelt : seedItems.slice(Math.ceil(seedItems.length / 2));

    const spineH = 8;
    const rearH = Math.round((inner.h - spineH - 3) * 0.54);
    const spineY = inner.y + rearH + 1.5;
    const frontY = spineY + spineH + 1.5;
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
      ...packStripRows(rearList, { x: inner.x, y: inner.y, w: inner.w, h: rearH }, params.siteArea, 0),
      spineZone,
      ...packStripRows(frontList, { x: inner.x, y: frontY, w: inner.w, h: frontH }, params.siteArea, 3),
    ];
  } else {
    // 任务书精准排布：按任务书功能清单面积权重直接网格排布
    zones = packStripRows(seedItems, inner, params.siteArea, 0);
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
