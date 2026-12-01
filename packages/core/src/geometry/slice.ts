// 纯计算小工具：没有 IO、没有框架，全部可在浏览器/Node/测试里跑。
// 与旧 server/src/util.mjs 保持同语义——那边继续服务 legacy，这边服务 v2，
// 等 P7 退役 legacy 后再删那一份。
import type { Rect } from '../schemas/common.js';

/** 权重切分的输入：任意带 weight 的条目。 */
export interface Weighted {
  weight?: number;
}

/**
 * 递归二分切分：每次按权重把矩形切两半，保证切出来的块互不重叠且铺满。
 * 分区与面积预算原型共用这一份，避免两个算法各自漂移。
 *
 * 切分方向在每一层交替（x → y → x …），所以块是长短交错的条带，
 * 而不是一刀切到底的平行带——这是旧分区图「像总平」而不是「像表格」的原因。
 */
export function sliceRect<T extends Weighted>(
  rect: Rect,
  items: T[],
  axis: 'x' | 'y',
): (T & Rect)[] {
  if (items.length === 1) return [{ ...items[0]!, ...rect }];
  if (items.length === 0) return [];

  const weightSum = (list: T[]): number =>
    list.reduce((s, item) => s + (Number(item.weight) || 1), 0);

  const total = weightSum(items);
  let acc = 0;
  let cut = 1;
  for (let i = 0; i < items.length - 1; i += 1) {
    acc += Number(items[i]!.weight) || 1;
    if (acc >= total / 2) {
      cut = i + 1;
      break;
    }
    cut = i + 1;
  }
  const groupA = items.slice(0, cut);
  const groupB = items.slice(cut);
  if (!groupB.length) return [{ ...items[0]!, ...rect }];

  const ratio = weightSum(groupA) / total;
  const nextAxis: 'x' | 'y' = axis === 'x' ? 'y' : 'x';

  if (axis === 'x') {
    const wa = rect.w * ratio;
    return [
      ...sliceRect({ x: rect.x, y: rect.y, w: wa, h: rect.h }, groupA, nextAxis),
      ...sliceRect({ x: rect.x + wa, y: rect.y, w: rect.w - wa, h: rect.h }, groupB, nextAxis),
    ];
  }
  const ha = rect.h * ratio;
  return [
    ...sliceRect({ x: rect.x, y: rect.y, w: rect.w, h: ha }, groupA, nextAxis),
    ...sliceRect({ x: rect.x, y: rect.y + ha, w: rect.w, h: rect.h - ha }, groupB, nextAxis),
  ];
}
