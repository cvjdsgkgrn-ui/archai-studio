// 训练图文件名 → 英文 caption 模板。
//
// 放在 core 的原因：这是一条纯规则——同样的文件名永远得到同一句 caption，
// 没有文件系统访问、没有随机、没有网络，训练脚本和预览面板都能直接复用。

/** caption 类别。other 是兜底，保证任何文件名都有输出。 */
type CaptionCategory =
  | 'cover'
  | 'project'
  | 'zoning'
  | 'massing'
  | 'agent'
  | 'style'
  | 'site'
  | 'chain'
  | 'other';

/** 所有 caption 共用的触发词前缀，训练侧依赖它识别 archai_studio_ui 风格。 */
const CAPTION_PREFIX = 'archai_studio_ui,';

/** 每个类别一句英文模板，均以 CAPTION_PREFIX 开头，可直接作为训练 caption。 */
const CAPTION_TEMPLATES: Readonly<Record<CaptionCategory, string>> = {
  cover: `${CAPTION_PREFIX} architectural presentation cover with a clean title layout and a hero building render`,
  project: `${CAPTION_PREFIX} architectural project image showing the building exterior and its overall composition`,
  zoning: `${CAPTION_PREFIX} architectural zoning diagram showing functional zones and land-use blocks in plan view`,
  massing: `${CAPTION_PREFIX} architectural massing study showing building volumes and block composition in three-quarter view`,
  agent: `${CAPTION_PREFIX} studio agent avatar illustration with a clean character portrait and soft studio lighting`,
  style: `${CAPTION_PREFIX} architectural style reference showing material, color and rendering treatment of a facade`,
  site: `${CAPTION_PREFIX} architectural site plan showing plot boundary, surrounding context and circulation`,
  chain: `${CAPTION_PREFIX} design workflow chain diagram showing the step-by-step process from concept to final output`,
  other: `${CAPTION_PREFIX} architectural reference image with a clean studio presentation`,
};

interface CategoryRule {
  readonly category: CaptionCategory;
  readonly keywords: readonly string[];
}

// 命中多个关键词时取列表里第一个：先认封面/图种这类明确的角色词，
// 再认 zoning、massing、site 等具体图纸类型，最后才落到泛化的 project。
// 匹配用的是「单词前缀」而不是裸子串，避免 discover、website 这类误判。
const CATEGORY_RULES: readonly CategoryRule[] = [
  { category: 'cover', keywords: ['cover'] },
  { category: 'zoning', keywords: ['zoning', 'zone'] },
  { category: 'massing', keywords: ['massing'] },
  { category: 'site', keywords: ['site'] },
  { category: 'agent', keywords: ['agent'] },
  { category: 'style', keywords: ['style'] },
  { category: 'chain', keywords: ['chain'] },
  { category: 'project', keywords: ['project'] },
];

/**
 * 把文件名拆成小写单词：去掉目录与扩展名，按 camelCase、连字符、下划线、空格切分。
 * 只保留 a-z0-9，中文等非拉丁文件名会得到空数组，最终走 other 兜底。
 */
function splitTokens(fileName: string): readonly string[] {
  const base = fileName.replace(/^.*[/\\]/, '').replace(/\.(?=[^.]+$)/, '');
  const spaced = base
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return spaced.length === 0 ? [] : spaced.split(/\s+/);
}

/**
 * 根据文件名中的关键词返回对应的英文 caption。
 * 纯函数：不读文件、不查环境，只做字符串判断；无法归类时返回 other 模板。
 */
export function captionFor(fileName: string): string {
  const tokens = splitTokens(fileName);
  for (const rule of CATEGORY_RULES) {
    if (tokens.some((token) => rule.keywords.some((keyword) => token.startsWith(keyword)))) {
      return CAPTION_TEMPLATES[rule.category];
    }
  }
  return CAPTION_TEMPLATES.other;
}
