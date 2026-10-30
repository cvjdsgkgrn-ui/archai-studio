// 区位/红线分析器：解析地块 → 生成功能分区 + SVG 草图
import { defaultAi } from '../ai/provider.mjs';

export const DEFAULT_ZONES = [
  { name: '主入口', x: 30, y: 40, w: 40, h: 20, label: '入口广场', color: '#f2c94c' },
  { name: '主要体块', x: 45, y: 45, w: 60, h: 35, label: '主体功能', color: '#56ccf2' },
  { name: '开放空间', x: 20, y: 30, w: 35, h: 25, label: '公共庭园', color: '#6fcf97' },
  { name: '附属空间', x: 60, y: 20, w: 30, h: 18, label: '服务/后勤', color: '#f2994a' },
];

// 由地块文本抽取简略关键词，调整分区权重（mock 启发式）
function parseSite(site = '') {
  const s = String(site).toLowerCase();
  const kw = (w) => s.includes(w);
  return {
    hasWater: kw('水') || kw('河') || kw('湖'),
    hasGreen: kw('绿地') || kw('公园') || kw('树'),
    urban: kw('城市') || kw('街'),
    area: (s.match(/(\d+)\s*m2|(\d+)\s*平方米|(\d+)\s*㎡/) || [])[1] || '',
  };
}

export function analyzeZoning({ site = '', siteName = '未命名地块', ai = defaultAi() } = {}) {
  const p = parseSite(site);
  const zones = [...DEFAULT_ZONES.map((z) => ({ ...z }))];

  // 若检测到水体/绿地，把主体体块略让位、开放空间更大
  if (p.hasWater || p.hasGreen) {
    const green = zones.find((z) => z.name === '开放空间');
    if (green) { green.w = 42; green.h = 30; }
  }
  const areaNote = p.area ? `，估算用地约 ${p.area} m²` : '';
  const siteAnalysis = `地块「${siteName}」${p.hasWater ? '临水' : ''}${p.hasGreen ? '近绿' : ''}${p.urban ? '位处城市环境' : ''}${areaNote}，宜采用「开放空间+主体体块+示意图意向分区」布局。`;

  // 生成 SVG 草图（手绘线框风）：地块外框 + 分区色块 + 标注
  const svg = buildSvg(siteName, zones);
  return { zones, siteAnalysis, svg };
}

export function buildSvg(siteName, zones) {
  // 分区块 ad-hoc 布局在一个 200x140 画布，带指北针与图例
  const blocks = zones
    .map((z) => `<rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="3" fill="${z.color}" opacity="0.55" stroke="#333" stroke-width="1.2"/>
      <text x="${z.x + z.w / 2}" y="${z.y + z.h / 2}" text-anchor="middle" dominant-baseline="middle" font-size="10">${z.label}</text>`)
    .join('\n  ');
  return `<svg viewBox="0 0 220 160" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif">
  <rect x="15" y="15" width="190" height="130" fill="none" stroke="#555" stroke-width="2" stroke-dasharray="6 3"/>
  <text x="20" y="28" font-size="9" fill="#888">R 红线示意</text>
  <text x="20" y="40" font-size="9" fill="#888">N ↑</text>
  ${blocks}
</svg>`;
}