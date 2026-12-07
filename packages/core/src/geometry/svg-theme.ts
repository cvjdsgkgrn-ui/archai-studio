// SVG 导出配色：几何生成仍按原逻辑出纸感图，导出时只换一套颜色。
//
// 为什么不在每个画图函数里塞 if：几何与配色是两件事。统一在这里做映射，
// 新增一个导出格式时不必再把调色板复制一遍；默认（不传 theme）保持旧纸感字节不变。

export type SvgTheme = 'paper' | 'linework';

const LINE_WORK: readonly (readonly [string, string])[] = [
  // 背景 / 纸
  ['#f7f4ec', '#ffffff'],
  ['#fbf8f1', '#ffffff'],
  // 墨色 / 次级文字
  ['#1f1f1b', '#0f172a'],
  ['#23231f', '#0f172a'],
  ['#41413a', '#334155'],
  ['#3c3c36', '#334155'],
  ['#3a3a33', '#334155'],
  ['#6a6a60', '#64748b'],
  ['#6f6b5f', '#64748b'],
  ['#5b564a', '#64748b'],
  ['#55554c', '#64748b'],
  ['#8b8578', '#64748b'],
  // 网格 / 辅助线
  ['#dcd6c8', '#e2e8f0'],
  ['#e3ddcc', '#e2e8f0'],
  ['#d9d3c3', '#e2e8f0'],
  // 红线 / 警示
  ['#b0392b', '#e11d48'],
  ['#a8402f', '#e11d48'],
  // 地面 / 楼面线
  ['#e9e4d7', '#f1f5f9'],
  ['#5b5b52', '#64748b'],
  // 旧纸感分区色 → 前端 Linework 分区色
  ['#c3ccd4', '#cbd8ec'],
  ['#d8cbb6', '#ddd6ee'],
  ['#e6d9b4', '#f0e3c6'],
  ['#bfcdb6', '#cfe1d3'],
  ['#d6d2c8', '#dbe1ea'],
  ['#cfd6c7', '#d7e3dc'],
  ['#d9cfc0', '#e5dcef'],
  ['#c9d2d6', '#dbe5f2'],
  ['#dcd2bd', '#f0e3c6'],
  // 斜线填充
  ['#6b6b63', '#94a3b8'],
  ['#5c6b57', '#64748b'],
];

/** 把纸感 SVG 换成 Linework 冷灰配色；未知主题原样返回。 */
export function themeSvg(svg: string, theme?: string): string {
  if (theme !== 'linework') return svg;
  let out = svg;
  for (const [from, to] of LINE_WORK) out = out.split(from).join(to);
  return out;
}
