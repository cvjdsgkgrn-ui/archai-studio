// 图片管线的纯函数部分：候选提取、关键词分组、自动归类。
//
// 为什么这些进 core：三条都是「给定输入，输出确定」的字符串处理，
// 没有 IO、没有网络。放在 core 才能被对照测试盯住。
// 指纹（sha256）留在 api —— core 不碰 node:crypto。

// 关键词按「强特征 / 弱特征」分开：强特征（平面图、总平面、轴测）出现一个就能定，
// 弱特征（大厅、空间）常见于泛描述，单独出现不足以定组。之前表里缺「平面图」
// 「透视图」这类完整词，导致「首层平面图」只匹配到「平面」两次去重后算 1 分，
// 和「大厅」打平进未归类。
export const GROUP_DEFS = [
  {
    key: 'site',
    label: '场地图',
    kw: ['基地', '场地', '区位', '总平面', '总平', '鸟瞰', '航拍', 'site', 'location', 'context', 'aerial'],
    strong: ['总平面', '鸟瞰', '航拍', 'aerial'],
  },
  {
    key: 'mass',
    label: '体块图',
    kw: ['体块', '体量', '造型', '概念', '外观', 'massing', 'concept', 'axonometric', '轴测'],
    strong: ['体块', 'massing', 'axonometric', '轴测'],
  },
  {
    key: 'plan',
    label: '平面图',
    kw: ['平面图', '平面', '首层', '二层', '三层', '布局', 'plan', 'floor', 'layout', 'diagram'],
    strong: ['平面图', '平面', 'plan', 'floor'],
  },
  {
    key: 'space',
    label: '空间图',
    kw: ['室内', '内部空间', '中庭', '大厅', '通高', 'interior', 'atrium', '室内空间'],
    strong: [] as string[],
  },
  {
    key: 'detail',
    label: '细部图',
    kw: ['细部', '节点', '材质', '材料', '构造', 'detail', 'material', 'facade', 'façade', 'construction'],
    strong: ['细部', '节点', '材质', '构造', 'detail', 'material'],
  },
] as const;

export const GROUP_LABELS: readonly string[] = [...GROUP_DEFS.map((g) => g.label), '未归类'];

export interface ImageContext {
  before?: string;
  after?: string;
}

export interface ImageCandidate {
  src: string;
  alt: string;
  context: ImageContext;
}

export interface ExtractedImage extends ImageCandidate {
  src: string;
  alt: string;
  context: { before: string; after: string };
}

/**
 * 从 HTML 提取候选图片（含懒加载属性），不做域名判断。
 * 域名过滤由调用方用 preset 的 pickTag 决定 —— core 不知道站点规则。
 */
export function extractImageUrls(
  html = '',
  options: { pickTag?: (tag: string, src: string) => boolean } = {},
): ExtractedImage[] {
  const re = /<img\b[^>]*>/gi;
  const out: ExtractedImage[] = [];
  let match = re.exec(html);
  while (match !== null) {
    const tag = match[0];
    let src =
      /(?:data-src|data-original|data-lazy-src|data-image)=["']([^"']+)["']/i.exec(tag)?.[1] ??
      /src=["']([^"']+)["']/i.exec(tag)?.[1] ??
      /srcset=["']([^"'\s,]+)/i.exec(tag)?.[1];
    if (!src) {
      match = re.exec(html);
      continue;
    }
    src = src.trim().split(/\s/)[0] ?? '';
    const skip =
      !src ||
      /^data:/i.test(src) ||
      (!/^https?:\/\//i.test(src) && !src.startsWith('/')) ||
      /\.(svg|ico|gif)(\?|$)/i.test(src);
    if (skip) {
      match = re.exec(html);
      continue;
    }
    if (src.startsWith('//')) src = `https:${src}`;
    if (options.pickTag && !options.pickTag(tag, src)) {
      match = re.exec(html);
      continue;
    }
    const alt = /alt=["']([^"']*)["']/i.exec(tag)?.[1] ?? '';
    // 图片前后各 1200 字纯文本：建筑站点 alt 常是版权描述，真正能用的线索在邻近段落。
    // 去标签由调用方决定（这里只切原文，避免 core 依赖 HTML 解析）。
    const before = String(html).slice(Math.max(0, match.index - 1200), match.index);
    const after = String(html).slice(match.index + tag.length, match.index + tag.length + 1200);
    out.push({ src, alt, context: { before, after } });
    if (out.length >= 40) break;
    match = re.exec(html);
  }
  return out;
}

export interface GroupScore {
  label: string;
  score: number;
  matched: { keyword: string; where: string; strong: boolean }[];
}

export function scoreGroups(input: { alt?: string; context?: string; src?: string } = {}): GroupScore[] {
  const { alt = '', context = '', src = '' } = input;
  // URL 里的英文关键词权重最高，其次是 alt，最后是上下文；命中词一起返回，便于复核。
  const hay = [
    { text: String(src).toLowerCase(), weight: 3, where: 'URL' },
    { text: String(alt).toLowerCase(), weight: 2, where: 'alt' },
    { text: String(context).toLowerCase(), weight: 1, where: '正文' },
  ];
  return GROUP_DEFS.map((group) => {
    const matched: GroupScore['matched'] = [];
    let score = 0;
    for (const field of hay) {
      for (const keyword of group.kw) {
        if (!field.text.includes(keyword.toLowerCase())) continue;
        if (matched.some((item) => item.keyword === keyword)) continue;
        // 强特征再加一份权重：同一个词出现即能定组，弱特征只作旁证。
        const strong = (group.strong as readonly string[]).includes(keyword);
        score += field.weight * (strong ? 2 : 1);
        matched.push({ keyword, where: field.where, strong });
      }
    }
    return { label: group.label, score, matched };
  }).sort((a, b) => b.score - a.score);
}

export interface AutoTagResult {
  tags: string[];
  group_type: string;
  reason: string;
  confidence: number;
}

export function autoTag(input: { alt?: string; context?: string; src?: string } = {}): AutoTagResult {
  const ranked = scoreGroups(input);
  const best = ranked[0];
  // GROUP_DEFS 恒非空，所以 best 一定有值；显式收窄是为了让下面的读取不用反复 ?.
  if (!best) return { tags: [], group_type: '未归类', reason: '没有足够的关键词线索', confidence: 0 };
  const tags = ranked.filter((item) => item.score > 0).map((item) => item.label);
  // 阈值不能只看绝对分：命中多个组时每组分都低，会把「其实有线索」判成未归类。
  // 改看「最高分是否明显领先」——有 1 分且唯一，或者领先第二名 1 分以上，都算有依据。
  const second = ranked[1]?.score ?? 0;
  const confident = best.score > 0 && (best.score >= 2 || best.score > second);
  return {
    tags,
    group_type: confident ? best.label : '未归类',
    reason: confident
      ? best.matched.slice(0, 3).map((item) => `${item.keyword}（${item.where}）`).join('、')
      : '没有足够的关键词线索',
    confidence: Math.min(1, best.score / 6),
  };
}

/** 故事板分组：按固定顺序排，未归类的放最后。 */
export function groupStoryboard<T extends { group_type?: string }>(
  images: readonly T[],
): { key: string; label: string; images: T[] }[] {
  const groups = GROUP_DEFS.map((g) => ({
    key: g.key as string,
    label: g.label as string,
    images: images.filter((i) => i.group_type === g.label),
  })).filter((g) => g.images.length);
  const ungrouped = images.filter((i) => !GROUP_DEFS.some((g) => g.label === i.group_type));
  if (ungrouped.length) groups.push({ key: 'other', label: '未归类', images: ungrouped });
  return groups;
}