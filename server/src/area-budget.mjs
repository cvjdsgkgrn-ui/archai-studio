// 面积预算：先把任务书的面积目标分成分区预算，再交给切分算法落几何。
// 已接入 zoning（带总建面的任务书走这条路径）；输入输出都是纯数据，同输入同输出。
// 取证与口径见 docs/research/2026-11-16-area-budget.md 等三篇研究稿。
import { clamp, round, sliceRect, cnNumber } from './util.mjs';
import { serviceHints } from './services/services-ground.mjs';

// 面积库：存的是“分区占地（footprint）”，不是建筑面积。
// 依据 JGJ 57-2016 与建成项目量级，取值都是区间；原型取中点做目标，容量不够时退回下限。
// 观众厅每座 0.70–0.80 ㎡（5.2.1）只是厅内指标，舞台/后台/前厅另计，所以这里给的是整块占地。
const AREA_LIBRARY = [
  { kw: ['剧场', '剧院', '演出', '舞台'], perSeat: [1.85, 3.0], floors: 2, anchor: true, kind: 'volume' },
  { kw: ['黑匣子'], fixed: [225, 400], floors: 1, kind: 'volume' },
  { kw: ['排练'], fixed: [150, 250], floors: 1, kind: 'volume' },
  { kw: ['咖啡', '餐饮'], fixed: [100, 200], floors: 1, kind: 'support' },
  { kw: ['门厅', '接待'], fixed: [80, 150], floors: 1, kind: 'support' },
  { kw: ['展厅', '展览'], fixed: [300, 600], floors: 1, kind: 'volume' },
  { kw: ['办公', '工作室'], fixed: [150, 300], floors: 3, kind: 'volume' },
];

const FALLBACK = { fixed: [100, 200], floors: 2, kind: 'volume' };

// 地下设备房 + 车库的面积估算：车库按车位数 × 单车位面积（含车道与坡道），设备房单列。
// 参数留在这里是为了等规范取证落定后只改一处；默认值是工程区间，不是规范下限。
export function estimateBasement({ parkingSpaces = 18, areaPerSpace = 32, equipmentGfa = 280, auxGfa = 94 } = {}) {
  const garageGfa = round(clamp(Number(parkingSpaces) || 0, 0, 500) * clamp(Number(areaPerSpace) || 32, 20, 45), 1);
  const equipment = round(Number(equipmentGfa) || 0, 1);
  const aux = round(Number(auxGfa) || 0, 1);
  return {
    parkingSpaces: Number(parkingSpaces) || 0,
    areaPerSpace: Number(areaPerSpace) || 32,
    garageGfa,
    equipmentGfa: equipment,
    auxGfa: aux,
    totalGfa: round(garageGfa + equipment + aux, 1),
  };
}

function matchLibrary(label = '') {
  const text = String(label);
  return AREA_LIBRARY.find((entry) => entry.kw.some((kw) => text.includes(kw))) || FALLBACK;
}

// 任务书里写明的功能清单：「观众厅 620㎡」「门厅：320 平方米」「排练厅(200㎡)」。
//
// 为什么需要这条：面积库 AREA_LIBRARY 只有 7 组关键词，任务书写 14 个功能只会命中 5 个，
// 剩下的全靠一块“未分配面积”兜着（实测占掉半张图）。用户已经把面积写清楚了，
// 再拿关键词表去猜，等于扔掉输入。
//
// 只认「名字 + 面积」紧挨着的写法；名字后面必须紧跟数字。名字取前一个分隔符之后的部分，
// 所以「300 座小剧场、含与咖啡厅」这种没有数字的仍然走面积库，不会误吃。
const EXPLICIT_PROGRAM_RE = /([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9/]{0,9})\s*[（(]?\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平方米|平米)/g;

export function parseExplicitPrograms(text = '') {
  const source = String(text ?? '');
  const out = [];
  const seen = new Set();
  for (const match of source.matchAll(EXPLICIT_PROGRAM_RE)) {
    // 名字前面可能粘着「含」「、」「和」之类的连接词，取最后一个分隔符之后
    const label = match[1].split(/[、，,；;。和与及含]/).pop().trim();
    const area = Number(match[2]);
    if (!label || !(area > 0)) continue;
    // 基地/用地/占地/红线写的是场地面积，不是功能
    if (/基地|用地|占地|红线|总建|建筑|面积|层$/.test(label)) continue;
    if (/^(约|共|计|合)/.test(label)) continue;
    const key = label + '|' + area;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label: label.slice(0, 12), area: round(area, 1) });
  }
  return out;
}

// 任务书预填：只提示，不直接当数据。3500㎡ 只有和“总建筑面积/总建面”同句时才算 GFA，
// 避免再次把总建面当成基地面积。
export function parseBudgetHints(text = '') {
  const source = String(text ?? '');
  const gfa = /(?:总建筑面积|总建面|建筑面积)[^0-9]{0,8}(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平方米|平米)/i.exec(source);
  let totalGfa = gfa ? Number(gfa[1]) : null;
  // 任务书常只写「约 3500㎡」不带「总建筑面积」四个字；跳过紧邻基地/用地/占地的面积，
  // 免得又把 3500 当成基地面积。
  if (!totalGfa) {
    // 无标签时只认「约 X㎡」这种写法，并取其中最大值；避免把「咖啡厅 100㎡」当成总建面。
    const candidates = [];
    for (const match of source.matchAll(/(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平方米|平米)/gi)) {
      const before = source.slice(Math.max(0, match.index - 10), match.index);
      if (/基地|用地|占地|红线/.test(before)) continue;
      if (!/约\s*$/.test(before)) continue;
      candidates.push(Number(match[1]));
    }
    if (candidates.length) totalGfa = Math.max(...candidates);
  }

  const floors = /地上\s*([一二三四五六七八九十\d]+)\s*层/.exec(source);
  const maxFloors = floors ? cnNumber(floors[1]) || null : null;

  const seats = {};
  const seatRe = /(\d+)\s*座\s*([\u4e00-\u9fa5/]{2,10})/g;
  let hit = seatRe.exec(source);
  while (hit) {
    seats[hit[2]] = Number(hit[1]);
    hit = seatRe.exec(source);
  }

  const hasBasement = /地下一层|地下一层设备房|地下室|地下车库/.test(source);

  const programs = AREA_LIBRARY
    .filter((entry) => entry.kw.some((kw) => source.includes(kw)))
    .map((entry) => {
      const label = entry.kw[0];
      const seatKey = Object.keys(seats).find((key) => entry.kw.some((kw) => key.includes(kw)));
      return { label, seats: seatKey ? seats[seatKey] : 0 };
    })
    .filter((program, index, list) => list.findIndex((p) => p.label === program.label) === index);

  return { totalGfa, maxFloors, seats, programs, hasBasement };
}

// 面积预算：目标 footprint 之和与可建基底比较；不够时锚点退到区间下限，其余按比例压缩。
// 目标值本身不缩水，缩的是“这次能落几何的部分”，差额逐项报出来。
export function buildAreaBudget({ site = {}, hints = {}, programs = [], openRatio = 0.15, setbacks = null } = {}) {
  const width = Number(site.width) || 80;
  const depth = Number(site.depth) || 60;
  const area = Number(site.area) || round(width * depth, 1);
  // 退线先扣：可建基底 = 退线内的范围 ×（1 − 开放空间比例）。
  const insetWidth = Math.max(0, width - (Number(setbacks?.west) || 0) - (Number(setbacks?.east) || 0));
  const insetDepth = Math.max(0, depth - (Number(setbacks?.north) || 0) - (Number(setbacks?.south) || 0));
  const insetArea = setbacks ? round(insetWidth * insetDepth, 1) : area;
  const openArea = round(insetArea * clamp(openRatio, 0, 0.6), 1);
  const buildableArea = round(insetArea - openArea, 1);
  const maxFloors = clamp(Number(hints.maxFloors) || 4, 1, 40);

  const source = Array.isArray(programs) && programs.length ? programs : hints.programs || [];
  const items = source
    .filter((program) => program && typeof program === 'object' && !Array.isArray(program))
    .map((program, index) => {
      const label = String(program.label || `功能 ${index + 1}`).slice(0, 20);
      const lib = matchLibrary(label);
      const seats = Number(program.seats) || Number(hints.seats?.[label]) || 0;
      const explicit = Number(program.area);
      // 写明面积时按单层理解：用户报的是这个房间的面积，不该再猜它叠几层。
      // 早先沿用面积库的 2–3 层，把 2440㎡ 的清单算成 3500㎡ 地上建面，凭空报出「超出硬约束」。
      const floors = clamp(Number(program.floors) || (explicit > 0 ? 1 : lib.floors) || 2, 1, 40);
      const range = lib.perSeat
        ? [lib.perSeat[0] * seats, lib.perSeat[1] * seats]
        : lib.fixed;
      const [minFootprint, maxFootprint] = explicit > 0
        ? [round(explicit, 1), round(explicit, 1)]
        : [round(range[0], 1), round(range[1], 1)];
      const targetFootprint = explicit > 0 ? round(explicit, 1) : round((minFootprint + maxFootprint) / 2, 1);
      return {
        label,
        kind: program.kind === 'support' ? 'support' : lib.kind,
        seats,
        floors,
        anchor: Boolean(lib.anchor) && seats > 0,
        minFootprint,
        maxFootprint,
        targetFootprint,
      };
    });

  const demand = round(items.reduce((sum, item) => sum + item.targetFootprint, 0), 1);

  // 分配：容量够就用目标；不够时锚点保下限，其余按目标比例分剩余容量。
  const anchorMin = items.filter((item) => item.anchor).reduce((sum, item) => sum + item.minFootprint, 0);
  const flexDemand = items.filter((item) => !item.anchor).reduce((sum, item) => sum + item.targetFootprint, 0);
  const flexCapacity = Math.max(0, buildableArea - anchorMin);
  const flexScale = flexDemand > 0 ? Math.min(1, flexCapacity / flexDemand) : 0;
  const allScale = demand > 0 ? Math.min(1, buildableArea / demand) : 0;

  // 几何：入口广场占临街一条带，其余按分配到的 footprint 权重递归二分。
  // 有退线时先在归一化坐标里扣掉，再在退线内切功能；否则入口广场会压到红线上。
  const insetNorm = setbacks
    ? {
      x: round((Number(setbacks.west) || 0) / width * 100, 2),
      y: round((Number(setbacks.north) || 0) / depth * 100, 2),
      w: round((width - (Number(setbacks.west) || 0) - (Number(setbacks.east) || 0)) / width * 100, 2),
      h: round((depth - (Number(setbacks.north) || 0) - (Number(setbacks.south) || 0)) / depth * 100, 2),
    }
    : { x: 0, y: 0, w: 100, h: 100 };
  const openPct = round(clamp(openRatio, 0, 0.6) * insetNorm.h, 2);
  const entry = {
    x: insetNorm.x,
    y: insetNorm.y + insetNorm.h - openPct,
    w: insetNorm.w,
    h: openPct,
    label: '入口广场',
    kind: 'plaza',
    floors: 0,
    id: 'entry',
  };
  const work = { x: insetNorm.x, y: insetNorm.y, w: insetNorm.w, h: insetNorm.h - openPct };
  const planned = items
    .map((item) => {
      let allocated = item.targetFootprint;
      if (demand > buildableArea) {
        if (anchorMin <= buildableArea) {
          allocated = item.anchor ? item.minFootprint : item.targetFootprint * flexScale;
        } else {
          allocated = item.targetFootprint * allScale;
        }
      }
      return { ...item, allocatedFootprint: round(allocated, 1) };
    })
    .filter((item) => item.allocatedFootprint > 0.1);
  // 权重用绝对面积（㎡）；容量有富余时补一块“未分配”，保证几何按真实面积落位，
  // 而不是把富余摊回每个分区、把 727㎡ 的剧场放大成 13346㎡。
  const allocatedSum = round(planned.reduce((sum, item) => sum + item.allocatedFootprint, 0), 1);
  const remainder = round(buildableArea - allocatedSum, 1);
  const geometryItems = planned.map((item) => ({ ...item, weight: item.allocatedFootprint }));
  if (remainder > 0.1) {
    geometryItems.push({ label: '未分配面积', kind: 'support', floors: 0, weight: remainder, allocatedFootprint: remainder });
  }
  const axis = work.w >= work.h ? 'x' : 'y';
  const placed = sliceRect(work, geometryItems, axis);
  const placedById = new Map(placed.map((zone) => [zone.label, zone]));

  // 分区要先从开放空间里切非机动车区，所以这里只算「切多大」需要的那部分。
  // 完整的 messages 等地下/地上目标算准之后再算（见下方 servicesFinal），
  // 否则人防会按含地下的总建面估，数字偏大。
  const servicesGeom = serviceHints({
    totalGfa: Number(hints.totalGfa) || 0,
    aboveGroundGfa: 0,
    openArea,
    parkingSpaces: Number(hints.parkingSpaces) || 18,
    hasBasement: Boolean(hints.hasBasement),
  });

  const zones = [{
    ...entry,
    // 面积按几何算，别再用整块基地乘比例：有退线时那样会把广场算到红线外。
    area: round((entry.w * entry.h) / 10000 * area, 1),
    color: '#e6d9b4',
  }];

  // 非机动车区从开放空间（广场带）里切，不占建筑基底。
  // 切不出来时保留广场并在分析里说明——不静默吞掉需求。
  const bikeArea = servicesGeom.zone?.ok ? servicesGeom.zone.allocated : 0;
  if (bikeArea > 0 && entry.w > 0) {
    const bikeW = round(clamp((bikeArea / area) * 10000 / entry.h, 0, entry.w), 2);
    const restW = round(entry.w - bikeW, 2);
    const biked = {
      id: 'bike',
      label: '非机动车',
      kind: 'circulation',
      floors: 0,
      x: entry.x,
      y: entry.y,
      w: bikeW,
      h: entry.h,
      area: round((bikeW * entry.h) / 10000 * area, 1),
      color: '#ced8c9',
      note: `约 ${servicesGeom.bikes.slots} 位，占地 ${bikeArea} ㎡（需求 ${servicesGeom.bikes.area.min}–${servicesGeom.bikes.area.max} ㎡）`,
    };
    if (restW > 1) {
      zones[0] = {
        ...zones[0],
        x: round(entry.x + bikeW, 2),
        w: restW,
        area: round((restW * entry.h) / 10000 * area, 1),
      };
      zones.push(biked);
    } else {
      // 开放空间被非机动车全占了：保留广场本身，把这条写进广场备注，别静默替换。
      zones[0] = {
        ...zones[0],
        area: round((entry.w * entry.h) / 10000 * area, 1),
        note: `${zones[0].note || ''}（非机动车 ${bikeArea}㎡ 需另找落点，此处未切分）`.trim(),
      };
    }
  }
  const budgetItems = items.map((item, index) => {
    const zone = placedById.get(item.label);
    const footprint = zone ? round((zone.w * zone.h) / 10000 * area, 1) : 0;
    if (zone) {
      zones.push({
        id: `p${index + 1}`,
        label: item.label,
        kind: item.kind,
        floors: item.floors,
        weight: item.allocatedFootprint,
        x: zone.x,
        y: zone.y,
        w: zone.w,
        h: zone.h,
        area: footprint,
        note: `${item.floors}F，目标占地 ${item.targetFootprint} m²`,
      });
    }
    return {
      label: item.label,
      seats: item.seats,
      floors: item.floors,
      anchor: item.anchor,
      rangeFootprint: [item.minFootprint, item.maxFootprint],
      targetFootprint: item.targetFootprint,
      drawnFootprint: footprint,
      gapFootprint: round(item.targetFootprint - footprint, 1),
      targetGfa: round(item.targetFootprint * item.floors, 1),
      achievedGfa: round(footprint * item.floors, 1),
      meetsMinimum: footprint + 0.1 >= item.minFootprint,
    };
  });

  const spare = placedById.get('未分配面积');
  if (spare) {
    zones.push({
      id: 'unassigned',
      label: '未分配面积',
      // 这是容量富余的用地，不是建筑。早先给成 support，体块阶段把它当可建体量，
      // 于是轴测图上凭空多出一块「未分配面积 2F」占了半张图。
      kind: 'circulation',
      floors: 0,
      weight: spare.weight,
      x: spare.x,
      y: spare.y,
      w: spare.w,
      h: spare.h,
      area: round((spare.w * spare.h) / 10000 * area, 1),
      note: '容量富余，尚未指定功能',
    });
  }

  const totalGfaRequired = Number(hints.totalGfa) || null;
  // 任务书写「约 3500㎡，地下一层设备房+车库，地上四层」时，3500 是含地下的总建面。
  // 地下面积优先用显式值；也能按车位数 × 单车位面积 + 设备房估；都没有才退回 28%。
  let basement = null;
  if (Number(hints.basementGfa)) {
    basement = { totalGfa: round(Number(hints.basementGfa), 1), garageGfa: null, equipmentGfa: null };
  } else if (Number(hints.parkingSpaces)) {
    basement = estimateBasement({
      parkingSpaces: hints.parkingSpaces,
      areaPerSpace: hints.areaPerSpace,
      equipmentGfa: hints.equipmentGfa,
    });
  } else if (hints.hasBasement && totalGfaRequired) {
    // 默认按取证建议：18 位 × 32㎡ + 设备 280 + 辅助 94 = 950㎡。
    basement = estimateBasement({});
  } else {
    basement = { totalGfa: 0, garageGfa: null, equipmentGfa: null };
  }
  const basementGfa = basement.totalGfa;
  const baselineSpaces = Number(basement.parkingSpaces) || 0;
  const aboveGroundTarget = totalGfaRequired
    ? round(Math.max(0, totalGfaRequired - basementGfa), 1)
    : round(budgetItems.reduce((sum, item) => sum + item.targetGfa, 0), 1);
  const achievedGfa = round(budgetItems.reduce((sum, item) => sum + item.achievedGfa, 0), 1);
  const unassignedGfa = round(Math.max(0, aboveGroundTarget - achievedGfa), 1);
  const overrunGfa = round(Math.max(0, achievedGfa - aboveGroundTarget), 1);
  const hardConstraintMet = overrunGfa <= 0.1;
  const capacityGfa = round(buildableArea * maxFloors, 1);
  const capacityGapGfa = round(aboveGroundTarget - capacityGfa, 1);
  const theater = budgetItems.find((item) => item.anchor);
  const splitLevel = hints.splitLevel !== false;
  // 现在地上目标算准了，重算一份带 messages 的：人防按地上建面估才准。
  const services = serviceHints({
    totalGfa: totalGfaRequired || achievedGfa,
    aboveGroundGfa: aboveGroundTarget,
    openArea,
    parkingSpaces: baselineSpaces,
    hasBasement: Boolean(hints.hasBasement),
  });

  const parts = [
    `面积预算：基地 ${width}×${depth} m（${area} m²）${setbacks ? `，退线后可建范围 ${round(insetWidth, 1)}×${round(insetDepth, 1)} m（${insetArea} m²）` : ''}，室外檐下广场 ${openArea} m²，可建基底 ${buildableArea} m²`,
  ];
  if (totalGfaRequired) {
    parts.push(`总建面 ${totalGfaRequired} m²（硬约束）：地下 ${basementGfa} + 地上功能 ${achievedGfa} + 未分配 ${unassignedGfa} = ${round(basementGfa + achievedGfa + unassignedGfa, 1)}`);
    if (!hardConstraintMet) parts.push(`功能目标超出硬约束 ${overrunGfa} m²，需要压缩功能或调整地下`);
  } else {
    parts.push(`按功能清单可提供地上 ${achievedGfa} m²`);
  }
  parts.push(`地上 ${aboveGroundTarget} m² 对四层可建容量 ${capacityGfa} m²（可建基底 ${buildableArea} × ${maxFloors} 层）${capacityGapGfa > 0 ? `，容量仍缺 ${capacityGapGfa} m²` : '，容量不是瓶颈'}`);
  if (theater) {
    parts.push(`剧场 ${theater.seats} 座要求 ${theater.rangeFootprint[0]}–${theater.rangeFootprint[1]} m²，分得 ${round(theater.drawnFootprint, 0)} m²`);
  }
  if (splitLevel) {
    parts.push('按半地下错层，剧场/舞台可落到半地下层');
    // ±0.000 按高侧；净高按 3.6 m 层高 − 0.2 m 楼板估。
    const net = 3.4;
    parts.push(`半地下判定：楼面在 ${round(-net / 2, 2)}–${round(-net / 3, 2)} m 之间按半地下（净高 ${net} m、埋深 1/3–1/2），更低的算地下`);
  }
  const shortItems = budgetItems.filter((item) => !item.meetsMinimum).map((item) => item.label);
  if (shortItems.length) parts.push(`${shortItems.join('、')}低于各自下限（按单层地面分配；地上四层的竖向叠放未建模）`);
  // 地面配套（非机动车 / 人防 / 坡道）：这几轮加的功能，之前只在 budget 里算了却没拼进分析句。
  for (const message of services.messages) parts.push(message);

  return {
    info: { width, depth, area, insetArea, openArea, buildableArea, maxFloors },
    zones,
    budget: {
      services,
      totalGfaRequired,
      basement: { ...basement, splitLevel },
      basementGfa,
      aboveGroundTarget,
      aboveGroundAchieved: achievedGfa,
      unassignedGfa,
      overrunGfa,
      hardConstraintMet,
      capacityGfa,
      capacityGapGfa,
      demandFootprint: demand,
      items: budgetItems,
    },
    analysis: `${parts.join('；')}。`,
  };
}
