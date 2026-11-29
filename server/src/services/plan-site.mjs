// 场地面积推导：功能 + 交通公共 + 室外空间。
//
// 这是之前一直错的根本：场地 2744 ㎡ 全是功能需求 1760 ㎡，
// Power 分区把整块地分完，每个单元被迫放大 1.55 倍 ——
// 观众厅从 620 长到 1265，这不是迭代参数能修的。
//
// 真实建筑的场地永远有富余，富余部分有明确用途：
//   交通与公共  走廊、门厅前区、楼梯、卫生间前室（占功能面积 30~38%）
//   室外空间    集散广场、庭院、道路、绿化（占 12~20%）
//   结构        墙体、柱、管井（占 6~8%）
//
// 这三项不是「浪费」，是建筑成立的前提。把它们显式算出来，
// 功能分区才有正确的基准面积。

const r2 = (v) => Math.round(v * 100) / 100;

/**
 * 场地推导。
 * @param {Array} program 功能表（含 area）
 * @param {object} opts
 *   siteArea   给定场地面积（可选；不给则按需求反推）
 *   aspect     场地长宽比
 *   roadSide   主路朝向
 */
export function deriveSite(program, opts = {}) {
  const programArea = program.reduce((a, p) => a + (Number(p.area) || 0), 0);

  // 交通与公共：功能面积的 32%（走廊按 2026 实测：主干 4m、支巷 2.4m）
  const circulationRatio = Number(opts.circulationRatio) || 0.32;
  // 结构：功能 + 交通 的 7%
  const structureRatio = Number(opts.structureRatio) || 0.07;
  // 室外：广场 + 庭院 + 绿化 + 道路
  const outdoorRatio = Number(opts.outdoorRatio) || 0.18;

  const circulation = programArea * circulationRatio;
  const structure = (programArea + circulation) * structureRatio;
  const indoor = programArea + circulation + structure;
  const outdoor = indoor * outdoorRatio;
  const derivedTotal = indoor + outdoor;

  const siteArea = Number(opts.siteArea) || derivedTotal;
  // 场地富余（或不足）：正数是多出来的空地，负数是塞不下
  const surplus = siteArea - derivedTotal;

  // 场地尺寸
  const aspect = Number(opts.aspect) || 1.6;
  let w;
  let d;
  if (opts.siteW && opts.siteD) {
    w = opts.siteW;
    d = opts.siteD;
  } else {
    d = Math.sqrt(siteArea / aspect);
    w = siteArea / d;
  }

  return {
    programArea: r2(programArea),
    circulation: r2(circulation),
    structure: r2(structure),
    indoor: r2(indoor),
    outdoor: r2(outdoor),
    derivedTotal: r2(derivedTotal),
    siteArea: r2(siteArea),
    surplus: r2(surplus),
    w: r2(w),
    d: r2(d),
    ratios: { circulation: circulationRatio, structure: structureRatio, outdoor: outdoorRatio },
  };
}

/**
 * 室外空间布置：广场、庭院、道路、绿化。
 * 这些不是「剩下的空地」，要按人流与朝向有位置。
 */
export function placeOutdoor(site, opts = {}) {
  const roadSide = opts.roadSide || 'south';
  const { w, d } = site;
  const out = [];

  const push = (kind, label, x, y, ww, dd, note) => {
    out.push({
      kind, label, x: r2(x), y: r2(y), w: r2(ww), d: r2(dd),
      area: r2(ww * dd), note: note || '',
    });
  };

  // 主入口广场：道路侧，占场地 25% 宽 × 12% 深
  const plazaW = w * 0.34;
  const plazaD = d * 0.13;
  if (roadSide === 'south') {
    push('plaza', '主入口广场', w * 0.33, 0, plazaW, plazaD, '集散与第一形象面');
  } else if (roadSide === 'north') {
    push('plaza', '主入口广场', w * 0.33, d - plazaD, plazaW, plazaD, '集散与第一形象面');
  } else if (roadSide === 'west') {
    push('plaza', '主入口广场', 0, d * 0.33, d * 0.13, d * 0.34, '集散与第一形象面');
  } else {
    push('plaza', '主入口广场', w - d * 0.13, d * 0.33, d * 0.13, d * 0.34, '集散与第一形象面');
  }

  // 庭院：场地中部或侧部留一块，给后台或咖啡采光
  const courtyardW = w * 0.16;
  const courtyardD = d * 0.18;
  push('courtyard', '内庭院', w * 0.52, d * 0.42, courtyardW, courtyardD, '采光、通风、视线缓冲');

  // 后勤场地：背面，货车回转
  const yardW = w * 0.26;
  const yardD = d * 0.10;
  if (roadSide === 'south') {
    push('service-yard', '后勤场地', w * 0.62, d - yardD, yardW, yardD, '货车回转与卸货缓冲');
  } else {
    push('service-yard', '后勤场地', w * 0.62, 0, yardW, yardD, '货车回转与卸货缓冲');
  }

  // 绿化带：沿场地一侧
  push('green', '绿化缓冲', w * 0.04, d * 0.60, w * 0.10, d * 0.20, '降噪与边界处理');

  // 道路：从道路侧进场地
  if (roadSide === 'south') {
    push('road', '场地道路', w * 0.08, 0, w * 0.06, d * 0.55, '车辆进入与消防通道');
  } else {
    push('road', '场地道路', w * 0.08, d * 0.45, w * 0.06, d * 0.55, '车辆进入与消防通道');
  }

  const totalOutdoor = out.reduce((a, o) => a + o.area, 0);
  return {
    items: out,
    totalArea: r2(totalOutdoor),
    targetArea: site.outdoor,
    adequate: totalOutdoor >= site.outdoor * 0.7,
  };
}

/**
 * 功能分区可用的净面积：场地 − 室外 − 后勤带外延。
 */
export function netBuildableArea(site, outdoor) {
  return r2(site.siteArea - outdoor.totalArea);
}
