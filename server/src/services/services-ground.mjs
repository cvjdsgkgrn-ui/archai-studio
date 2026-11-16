// 地面配套：非机动车要落位、人防只提示、机动车坡道要标清是否建模。
// 口径与来源见 docs/research/2026-11-16-basement-standards.md §3.3 与 ADR-0007。
import { round } from '../util.mjs';

// 上海 DG/TJ 08-7-2014 表 5.2.6 的非机动车指标：内部 3.5 + 外部 7.5 位/100㎡。
// 城市未定时按这组给区间——它是可查来源里唯一能换算到「位」的。
export const BIKE_RATE = { internal: 3.5, external: 7.5 };

// 单车位占地：D 级经验值 1.5–1.8 ㎡/位（含通道）。不是规范值。
export const BIKE_AREA_PER_SLOT = { min: 1.5, max: 1.8 };

// 人防：按地上建筑面积的比例估。各地不同，这里给区间并明确「需当地确认」。
export const CIVIL_DEFENSE_RATIO = { min: 0.02, max: 0.10 };

export const HUMAN_ONLY_SERVICES = [
  '人防配建比例与易地建设条件：由当地人防部门按项目性质核定，任务书通常不写。',
  '非机动车位的最终数量与位置：地方配建标准 + 现场可用场地共同决定。',
  '机动车坡道的形式与位置：依赖总图开口与市政道路条件。',
  '装卸车位与货车通行：依赖商业/后勤流线。',
];

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

// 非机动车需求：按 GFA 换算位数与占地面积区间。
export function bikeDemand({ totalGfa = 0, areaPerSlot = BIKE_AREA_PER_SLOT } = {}) {
  const gfa = num(totalGfa);
  if (!gfa) {
    return { ok: false, skipped: '没有总建筑面积，非机动车位无法按配建指标换算' };
  }
  const per100 = gfa / 100;
  const internal = Math.round(per100 * BIKE_RATE.internal);
  const external = Math.round(per100 * BIKE_RATE.external);
  const slots = internal + external;
  const area = {
    min: round(slots * num(areaPerSlot.min), 1),
    max: round(slots * num(areaPerSlot.max), 1),
  };
  return {
    ok: true,
    totalGfa: gfa,
    internal,
    external,
    slots,
    area,
    rate: BIKE_RATE,
    note: '按上海 DG/TJ 08-7-2014 表 5.2.6 内部 3.5 + 外部 7.5 位/100㎡；单车位 1.5–1.8㎡ 为经验值',
  };
}

// 人防：只给区间与提示，不画进几何。
export function civilDefenseEstimate({ aboveGroundGfa = 0, ratio = CIVIL_DEFENSE_RATIO } = {}) {
  const gfa = num(aboveGroundGfa);
  if (!gfa) {
    return { ok: false, skipped: '没有地上建筑面积，人防面积无法估算' };
  }
  return {
    ok: true,
    aboveGroundGfa: gfa,
    min: round(gfa * num(ratio.min), 1),
    max: round(gfa * num(ratio.max), 1),
    ratio,
    note: '按地上建筑面积的 2–10% 粗估；实际比例与是否易地建设由当地人防部门核定，本模型不画进几何',
  };
}

// 非机动车落位：在地面（含檐下广场）切一块给它，不占建筑基底。
// 取「需求面积上限」与「可用开放空间」的较小值，并说明是否放得下。
export function bikeZone({ demand = null, openArea = 0 } = {}) {
  if (!demand?.ok) return { ok: false, reason: demand?.skipped || '无非机动车需求' };
  const needed = demand.area.max;
  const available = num(openArea);
  const fits = available >= needed;
  return {
    ok: true,
    needed,
    available: round(available, 1),
    fits,
    // 放不下时按实际可用的 70% 切一块，留出通行；放得下就按需求上限。
    allocated: round(fits ? needed : Math.max(0, available * 0.7), 1),
    note: fits
      ? '非机动车可全部落在地面开放空间'
      : `地面开放空间只有 ${round(available, 1)}㎡，放不下 ${needed}㎡；需贴地棚架、半地下外露部分或另找场地`,
  };
}

// 机动车坡道：只做「有没有标出来」的检查，不猜位置。
export function rampNote({ parkingSpaces = 0, hasBasement = false } = {}) {
  if (!hasBasement || !num(parkingSpaces)) {
    return { needed: false, note: '' };
  }
  return {
    needed: true,
    note: `地下 ${num(parkingSpaces)} 个机动车位需要坡道；坡道位置与形式未建模，需在总图阶段确定`,
  };
}

// 汇总：给分析句与 rules 用。
export function serviceHints({ totalGfa = 0, aboveGroundGfa = 0, openArea = 0, parkingSpaces = 0, hasBasement = false } = {}) {
  const bikes = bikeDemand({ totalGfa });
  const defense = civilDefenseEstimate({ aboveGroundGfa });
  const zone = bikeZone({ demand: bikes, openArea });
  const ramp = rampNote({ parkingSpaces, hasBasement });
  const messages = [];
  if (bikes.ok) {
    messages.push(`非机动车约 ${bikes.slots} 位（内部 ${bikes.internal} + 外部 ${bikes.external}），需 ${bikes.area.min}–${bikes.area.max} ㎡`);
    if (zone.ok) messages.push(zone.note);
  }
  if (defense.ok) {
    messages.push(`人防可能占用 ${defense.min}–${defense.max} ㎡，需按当地要求确认`);
  }
  if (ramp.needed) messages.push(ramp.note);
  return { bikes, defense, zone, ramp, messages, humanOnly: HUMAN_ONLY_SERVICES };
}
