// 建造模型：把「功能分区」转成可建造的 3D 灰盒 + 建造轴测 + 参数化模型规则
// （方向②「建造模型」：从 2D 分区草图跨入真实体块 massing）
import { defaultAi } from '../ai/provider.mjs';

// 按功能标签给默认层数基准（AI 未介入/兜底用）
const LAYER_BASE = {
  '主体功能': 6, '入口广场': 1, '公共庭园': 1, '服务/后勤': 4, '附属空间': 3,
  '剧场/演出': 4, '排练厅': 2, '展厅/展览': 1, '咖啡厅': 1, '办公': 6, '商业': 3, '住宅/公寓': 8, '酒店': 7,
};
function baseLayers(label = '') {
  const found = Object.entries(LAYER_BASE).find(([k]) => label.includes(k));
  return found ? found[1] : 3;
}

// 用真实 AI 推断每个分区的 层数/高度 与 空间策略（提升建模合理性）
async function inferHeights(zones, brief, ai) {
  const list = zones.map((z) => `${z.label}(${z.w}x${z.h})`).join('、');
  const out = await ai.generate(
    '你是建筑学专家。下面是一个建筑地块的 2D 功能分区清单（宽x高为相对比例）与任务书。' +
    '请为每个分区判断合理的「层数」与「大致层高(m)」，并给出一句该体块的空间建造策略。\n' +
    `分区：${list}\n\n任务书：${brief}\n\n` +
    '只返回 JSON：{"zones":{"分区名":{"layers":数字,"floorH":数字米,"note":"..."},...}}。分区名用给出的原 label。', { signal: 'modelh' });
  let data;
  try { data = JSON.parse(out); } catch { data = null; }
  if (!data || !data.zones) return null;
  return data.zones;
}

export async function buildModel({ zones = [], blocks = null, brief = '', siteName = 'design', ai = defaultAi(), useAI = true } = {}) {
  // 情形1：前端已编辑 blocks —— 直接用（含用户改过的层数/层高/尺寸）
  if (blocks && blocks.length) {
    for (const b of blocks) {
      b.mW = Math.round(Number(b.mW) || 0); b.mD = Math.round(Number(b.mD) || 0);
      b.layers = Math.max(1, Math.round(Number(b.layers) || 1)); b.floorH = Math.max(2, Number(b.floorH) || 3.6);
      b.mH = b.layers * b.floorH;
    }
    const obj = buildObj(blocks, siteName);
    const axo = buildAxo(blocks, siteName);
    const rules = buildRules(blocks, siteName);
    return { blocks, obj, axo, rules };
  }
  // 情形2：从分区 + AI 推断
  const base = zones.map((z) => ({ ...z, layers: baseLayers(z.label), floorH: 3.6 }));
  // 真实 AI 可修正层数/层高
  if (useAI && ai && ai.provider !== 'mock') {
    const aiZ = await inferHeights(zones, brief, ai).catch(() => null);
    if (aiZ) {
      for (const b of base) {
        const r = aiZ[b.label];
        if (r) { b.layers = Math.max(1, Math.round(Number(r.layers) || baseLayers(b.label))); b.floorH = Number(r.floorH) || 3.6; b.note = r.note; }
      }
    }
  }
  for (const b of base) {
    b.mW = Math.round(b.w * 0.6); b.mD = Math.round(b.h * 0.6); b.mH = Math.round(b.layers * b.floorH);
    // 基地布局位置（分区网格 → 米，与体块同尺度），供等距预览拼成总平面
    b.ox = Math.round((b.x || 0) * 0.6); b.oy = Math.round((b.y || 0) * 0.6);
  }
  const obj = buildObj(base, siteName);
  const axo = buildAxo(base, siteName);
  const rules = buildRules(base, siteName);
  return { blocks: base, obj, axo, rules };
}

// 生成 OBJ 灰盒体块（每分区一个六面体，底部贴地、按层数叠加高度）
function buildObj(blocks, siteName) {
  const lines = [`# archai-studio massing — ${siteName}`, '# 顶点从地块西南角算起 (x: 东, z: 北), y 向上；单位米']
    .concat('# 体块 quad 面（灰色白模灰盒）');
  let o = 0;
  for (const b of blocks) {
    const x0 = -b.mW / 2, y0 = 0, z0 = -b.mD / 2;
    // 8 顶点：底面 0-3，顶面 4-7
    const v = [
      [x0, y0, z0], [x0 + b.mW, y0, z0], [x0 + b.mW, y0, z0 + b.mD], [x0, y0, z0 + b.mD],
      [x0, b.mH, z0], [x0 + b.mW, b.mH, z0], [x0 + b.mW, b.mH, z0 + b.mD], [x0, b.mH, z0 + b.mD],
    ];
    for (const [x, y, z] of v) lines.push(`v ${x.toFixed(1)} ${y.toFixed(1)} ${z.toFixed(1)}`);
    lines.push(`o ${b.label.replace(/\s+/g, '_')}`);
    // 6 quad 面（逆时针朝外）
    const f = [[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7],[4,5,6,7],[0,3,2,1]];
    for (const q of f) lines.push(`f ${q.map((i) => o + i + 1).join(' ')}`);
    o += 8;
  }
  return lines.join('\n');
}

// 生成建造轴测（分层拆解）SVG：每体块叠加 n 层色块，示意可建造堆叠
function buildAxo(blocks, siteName) {
  const W = 220, H = 170, pad = 18;
  const cellArea = (W - pad * 3) / blocks.length;
  const maxLayers = Math.max(1, ...blocks.map((b) => b.layers));
  const lw = Math.min(cellArea - 14, 60), lh = Math.min((H - pad * 3) / maxLayers, 12);
  const parts = blocks.map((b, i) => {
    const x = pad + i * (cellArea + pad) + (cellArea - lw) / 2;
    const baseY = H - pad;
    const stack = [];
    for (let l = 0; l < b.layers; l++) {
      const y = baseY - (l + 1) * lh;
      stack.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${lw}" height="${lh.toFixed(1)}" rx="1.5" fill="${b.color}" opacity="${0.35 + 0.45 * (l / maxLayers)}" stroke="#333" stroke-width="0.8"/>`);
    }
    return `<g>${stack.join('\n')}<text x="${(x + lw / 2).toFixed(1)}" y="${(baseY + 10).toFixed(1)}" text-anchor="middle" font-size="8" fill="#444">${b.label}·${b.layers}F</text></g>`;
  }).join('\n  ');
  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif">
  <rect x="${pad}" y="${pad}" width="${W - pad * 2}" height="${H - pad * 2}" fill="none" stroke="#666" stroke-dasharray="5 3"/>
  <text x="${pad}" y="${pad - 2}" font-size="8" fill="#888">建造堆叠轴测 · ${siteName}</text>
  ${parts}
</svg>`;
}

// 生成参数化模型规则：高度/退距/体块比例/功能堆叠顺序
function buildRules(blocks, siteName) {
  const byHeight = [...blocks].sort((a, b) => b.mH - a.mH);
  return {
    project: siteName,
    unit: 'm',
    totalFootprint: blocks.reduce((s, b) => s + b.mW * b.mD, 0),
    blocks: blocks.map((b) => ({
      label: b.label, w: b.mW, d: b.mD, h: b.mH, layers: b.layers, floorH: b.floorH,
      volume: b.mW * b.mD * b.mH,
      // 退距建议（相对红线）
      setback: Math.round(b.mH * 0.1 + 1),
      note: b.note || '',
    })),
    heightOrder: byHeight.map((b) => b.label),
    stackingTip: byHeight.slice(1).map((b) => b.label).join('、') ? `自高向低铺开，将 ${byHeight[0].label} 作为体量统领，${byHeight.slice(1).map((b) => b.label).join('、')} 依次退让。` : `${byHeight[0].label} 为唯一体量。`,
  };
}